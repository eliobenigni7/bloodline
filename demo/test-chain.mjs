// node demo/test-chain.mjs : one order through three apps. `connect` joins a shop to a depot and goes on to the books, whose invoice carries
// the number that the depot gave the shipment. It tests that every link is delivered once though processes are killed between them and the books are
// away, that a refused link stops the order by name and goes on when it's put right, what a change does halfway and later, and that a chain which
// ends in the shop doesn't go round. Then with an online service as the third app, lookups and a way back. It needs only Node, uses ports 8021 to 8024, 8786 and two from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// What the three small apps are made with: routes, and a file that survives a kill. `/test` sets what they do and tells what they were asked.
const WEB = `import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export type Request<P = unknown, A = unknown, B = unknown> = { params: P; answer?: A; body: B; key: string };
export interface Response<T> { sent?: T }
const routes: [string, RegExp, (req: any) => Promise<unknown>][] = [];
const add = (verb: string) => (path: string, does: (req: any) => Promise<unknown>) => { routes.push([verb, new RegExp('^' + path.replace(':id', '([^/]+)') + '$'), does]); };
export const app = { get: add('GET'), post: add('POST'), patch: add('PATCH') };
export const state: { asked: string[][]; hold: number; key: string; refuse: string; rows: any[]; seen: Record<string, unknown>; heard: string[] } = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { asked: [], hold: 0, key: '', refuse: '', rows: [], seen: {}, heard: [] };
export const keep = () => { writeFileSync('state.new', JSON.stringify(state)); renameSync('state.new', 'state.json'); };
export function repository<T extends { id: string }>() {
  return {
    async findById(id: string): Promise<T> { const row = state.rows.find((r) => r.id === id); if (!row) throw new Error('no ' + id); return { ...row }; },
    async save(row: T): Promise<T> { state.rows = [...state.rows.filter((r) => r.id !== row.id), row]; keep(); return row; },
  };
}
export const listen = (port: number) => createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const text = Buffer.concat(parts).toString(), body = text ? JSON.parse(text) : undefined;
  if (req.url === '/test') { Object.assign(state, body); keep(); return res.end(JSON.stringify(state)); }
  state.heard.push([req.headers.authorization ?? '', req.headers['x-api-key'] ?? ''].join('|'));
  const key = String(req.headers['idempotency-key'] ?? ''), known = req.method + ' ' + key;
  if (key) { state.asked.push([req.method!, req.url!, key, String(req.headers['x-api-key'] ?? ''), String(req.headers['bloodline-echo'] ?? '')]); keep(); }
  if ((key || req.url!.startsWith('/zones/')) && state.key && req.headers['x-api-key'] !== state.key) { res.writeHead(401); return res.end('who are you?'); }
  if (key && state.refuse && text.includes(state.refuse)) { res.writeHead(422, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ message: state.refuse + ' has no account' })); }
  for (const [verb, path, does] of routes) {
    const m = path.exec(req.url!);
    if (verb !== req.method || !m) continue;
    try {
      const said = key && state.seen[known] || await does({ params: { id: decodeURIComponent(m[1] ?? '') }, body });
      if (key) state.seen[known] = said;
      keep();
      if (key && state.hold) await new Promise((r) => setTimeout(r, state.hold));
      res.writeHead(verb === 'POST' ? 201 : 200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(said));
    } catch (e) { res.writeHead(409); return res.end(String(e)); }
  }
  res.writeHead(404);
  res.end();
}).listen(port, '127.0.0.1');
`;
const FILES = {
  'shop/web.ts': WEB,
  'shop/order.ts': `export interface Order {
  id: string;
  email: string;
  city: string;
  total: number;
  secretNote: string;
  invoiceNumber?: string;
}

export interface OrderPatch {
  city?: string;
  total?: number;
  invoiceNumber?: string;
}
`,
  'shop/server.ts': `import type { Order, OrderPatch } from './order.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const ordersRepository = repository<Order>();

export async function createOrder(dto: Order): Promise<Order> {
  const order = await ordersRepository.save(dto);
  return order;
}

export async function changeOrder(id: string, change: OrderPatch): Promise<Order> {
  const order = await ordersRepository.findById(id);
  Object.assign(order, change);
  await ordersRepository.save(order);
  return order;
}

app.post('/orders', async (req: Request<{}, Order, Order>) => createOrder(req.body));
app.get('/orders', async () => state.rows);
app.patch('/orders/:id', async (req: Request<{ id: string }, Order, OrderPatch>) => changeOrder(req.params.id, req.body));
const PORT = 8021;
listen(PORT);
`,
  'depot/web.ts': WEB,
  'depot/shipment.ts': `export interface ShipmentIn {
  orderId: string;
  city: string;
}

export interface Shipment extends ShipmentIn {
  id: string;
  number: string;
  handledBy: string;
}
`,
  'depot/server.ts': `import type { Shipment, ShipmentIn } from './shipment.ts';
import { app, listen, repository, state, type Request, type Response } from './web.ts';

const shipmentsRepository = repository<Shipment>();

export async function changeShipment(id: string, change: Partial<Shipment>): Promise<Shipment> {
  return shipmentsRepository.save({ ...await shipmentsRepository.findById(id), ...change });
}

export async function addShipment(dto: ShipmentIn): Promise<Shipment> {
  const n = String(state.rows.length + 1);
  return shipmentsRepository.save({ ...dto, id: n, number: 'SH-' + n.padStart(4, '0'), handledBy: 'Carla' });
}

app.post('/shipments', async (req: Request<{}, Shipment, ShipmentIn>, _res?: Response<Shipment>) => addShipment(req.body));
app.patch('/shipments/:id', async (req: Request<{ id: string }, Shipment, ShipmentIn>) => changeShipment(req.params.id, req.body));
const PORT = 8022;
listen(PORT);
`,
  'books/web.ts': WEB,
  'books/invoice.ts': `export interface InvoiceIn {
  orderId: string;
  email: string;
  total: number;
  shipmentNumber: string;
}

export interface Invoice extends InvoiceIn {
  id: string;
  number: string;
}
`,
  'books/server.ts': `import type { Invoice, InvoiceIn } from './invoice.ts';
import { app, listen, repository, state, type Request, type Response } from './web.ts';

const invoicesRepository = repository<Invoice>();

export async function changeInvoice(id: string, change: Partial<Invoice>): Promise<Invoice> {
  return invoicesRepository.save({ ...await invoicesRepository.findById(id), ...change });
}

export async function addInvoice(dto: InvoiceIn): Promise<Invoice> {
  const n = String(state.rows.length + 1);
  return invoicesRepository.save({ ...dto, id: 'i' + n, number: '2026/' + n });
}

app.post('/invoices', async (req: Request<{}, Invoice, InvoiceIn>, _res?: Response<Invoice>) => addInvoice(req.body));
app.patch('/invoices/:id', async (req: Request<{ id: string }, Invoice, InvoiceIn>) => changeInvoice(req.params.id, req.body));
const PORT = 8023;
listen(PORT);
`,
};

// The third app of the second part is an online service, known only by its description: a person signs in there with OAuth 2, and it takes forms.
const AT = 'http://127.0.0.1:8024';
const form = (schema) => ({ required: true, content: { 'application/x-www-form-urlencoded': { schema } } });
const gives = (name) => ({ description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/' + name } } } });
const INVOICE = { type: 'object', required: ['reference', 'account', 'total', 'shipmentNumber'], properties: { reference: { type: 'string', description: 'The id of the order' }, account: { type: 'string' }, total: { type: 'number' }, shipmentNumber: { type: 'string' }, zone: { type: 'string' } } };
const LEDGER = JSON.stringify({
  openapi: '3.0.0', info: { title: 'Ledger', version: '1' }, servers: [{ url: AT + '/v1' }], security: [{ person: ['invoices'] }],
  paths: {
    '/invoices': { post: { requestBody: form({ $ref: '#/components/schemas/InvoiceIn' }), responses: { 201: gives('Invoice') } } },
    '/invoices/{id}': { patch: { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: form({ $ref: '#/components/schemas/InvoiceIn' }), responses: { 200: gives('Invoice') } } },
  },
  components: {
    schemas: { InvoiceIn: INVOICE, Invoice: { type: 'object', properties: { id: { type: 'string' }, number: { type: 'string' } } } },
    securitySchemes: { person: { type: 'oauth2', flows: { authorizationCode: { authorizationUrl: AT + '/authorize', tokenUrl: AT + '/token', scopes: { invoices: 'Write invoices' } } } } },
  },
});
const SERVICE = `import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
const s = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { asked: [], heard: [], looked: [], codes: {}, tokens: {}, refresh: {}, rows: [], seen: {}, slowDown: 0, until: 0, early: 0, tooMany: 0, bad: [] };
const keep = () => { writeFileSync('state.new', JSON.stringify(s)); renameSync('state.new', 'state.json'); };
const send = (res, status, body, headers = {}) => { keep(); res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const secret = (what) => what + '-' + randomBytes(9).toString('hex');
createServer(async (req, res) => {
  let text = '';
  for await (const part of req) text += part;
  const url = new URL(req.url, '${AT}'), form = new URLSearchParams(text);
  if (url.pathname === '/test') { Object.assign(s, JSON.parse(text)); return send(res, 200, s); }
  if (url.pathname === '/openapi.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(readFileSync('openapi.json')); }
  if (url.pathname === '/authorize') { const code = secret('co'); s.codes[code] = url.searchParams.get('code_challenge'); keep(); res.writeHead(302, { location: url.searchParams.get('redirect_uri') + '?' + new URLSearchParams({ code, state: url.searchParams.get('state') }) }); return res.end(); }
  if (url.pathname === '/token') {
    const old = form.get('refresh_token'), code = form.get('code');
    if (code ? s.codes[code] !== createHash('sha256').update(form.get('code_verifier')).digest('base64url') : !s.refresh[old]) return send(res, 400, { error: 'invalid_grant', error_description: 'the yes was taken back' });
    delete s.codes[code]; delete s.refresh[old];
    const access = secret('at'), refresh = secret('rt');
    s.tokens[access] = 1; s.refresh[refresh] = 1;
    return send(res, 200, { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: 600 });
  }
  s.heard.push([req.headers.authorization ?? '', req.headers['x-api-key'] ?? ''].join('|'));
  if (!s.tokens[(req.headers.authorization ?? '').replace('Bearer ', '')]) return send(res, 401, { message: 'the token is no good' });
  if (url.pathname === '/v1/accounts') { const mail = url.searchParams.get('email'); s.looked.push(mail); return send(res, 200, { data: [{ id: 'A-' + mail.split('@')[0] }] }); }
  const key = req.headers['idempotency-key'];
  s.asked.push([req.method, url.pathname, key]);
  if (Date.now() < s.until) { s.early++; return send(res, 429, {}, { 'retry-after': '1' }); }
  if (s.slowDown) { s.slowDown = 0; s.tooMany++; s.until = Date.now() + 2000; return send(res, 429, { message: 'slow down' }, { 'retry-after': '2' }); }
  if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') s.bad.push(req.headers['content-type']);
  if (req.method === 'POST') { if (!s.seen[key]) { const n = String(s.rows.length + 1); s.rows.push(s.seen[key] = { ...Object.fromEntries(form), id: 'L' + n, number: 'R-' + n }); } return send(res, 201, s.seen[key]); }
  return send(res, 200, Object.assign(s.rows.find((r) => r.id === url.pathname.split('/').pop()), Object.fromEntries(form)));
}).listen(8024, '127.0.0.1');
`;
// The same shop and depot, where a shipment that leaves gets a code that the shop wants to know, and the depot wants a key.
const change2 = (text, ...pairs) => pairs.reduce((t, [a, b]) => { assert(t.includes(a), a); return t.replaceAll(a, b); }, text);
const SECOND = {
  ...Object.fromEntries(Object.entries(FILES).filter(([n]) => !n.startsWith('books/'))),
  'shop/order.ts': change2(FILES['shop/order.ts'], ['invoiceNumber?: string', 'trackingCode?: string']),
  'depot/shipment.ts': change2(FILES['depot/shipment.ts'], ['  city: string;\n', '  city: string;\n  zone?: string;\n'], ['  handledBy: string;\n', '  handledBy: string;\n  trackingCode?: string;\n']),
  'depot/server.ts': change2(FILES['depot/server.ts'], ['const PORT', `app.post('/shipments/:id/leave', async (req: Request) => changeShipment((req.params as any).id, { trackingCode: 'T-' + (req.params as any).id }));
app.get('/zones/:id', async (req: Request) => ({ zone: 'Z-' + (req.params as any).id }));
const PORT`]),
  'ledger/service.mjs': SERVICE,
  'ledger/openapi.json': LEDGER,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-chain-'));
const PORTS = { shop: 8021, depot: 8022, books: 8023, ledger: 8024 }, running = new Set();
let log = '';
const run = (cmd, args, cwd) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-4000)}`); await new Promise((r) => setTimeout(r, 30)); } };
const call = async (url, method = 'GET', body = undefined) => { const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert(r.ok, `${url} ${r.status}`); return r.json(); };
const state = (app, now = {}) => call(`http://127.0.0.1:${PORTS[app]}/test`, 'POST', now);
const start = async (app) => { const c = run(process.execPath, ['--no-warnings', 'server.ts'], app); await until(app, () => state(app)); return c; };
const contract = () => JSON.parse(readFileSync(join(work, 'link/contract.json'), 'utf8'));
const status = () => call(`http://127.0.0.1:${contract().port}/status`);
const bloodline = async () => { const b = run(exe, ['run', 'link'], '.'); await until('bloodline', status); return b; };
const says = (...args) => new Promise((done) => { const c = spawn(exe, args, { cwd: work }); let all = ''; for (const o of [c.stdout, c.stderr]) o.on('data', (d) => { all += d; }); c.on('close', () => done(all)); });
const said = (s) => console.log('ok  ' + s);
const unsent = () => { const d = join(work, 'shop/bloodline-unsent'); return existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => /\.(event|refused)$/.test(String(f))) : []; };
const settled = (sent, failed = 0) => until(`${sent} sent, ${failed} failed`, async () => { const { counts: c } = await status(); return !unsent().length && c.pending === 0 && c.sent === sent && c.failed === failed; });
const buy = (id, more = {}) => call('http://127.0.0.1:8021/orders', 'POST', { id, email: `${id}@example.com`, city: 'Rome', total: 10, secretNote: 'hush', ...more });
const change = (id, what) => call(`http://127.0.0.1:8021/orders/${id}`, 'PATCH', what);
const of = async (app, id) => (await state(app)).rows.filter((r) => r.orderId === id);
const keys = async (app) => (await state(app)).asked.map((a) => `${a[0]} ${a[2]}`);
const forget = () => Promise.all(['shop', 'depot', 'books'].map((a) => state(a, { asked: [] })));
/** Every order has one shipment and one invoice with its number. */
const whole = async (ids) => { for (const id of ids) { const [s, ...more] = await of('depot', id), [i, ...others] = await of('books', id); assert(s && i && !more.length && !others.length, id); assert.equal(i.shipmentNumber, s.number, id); } };
/** Answers the questions of `connect` by what they ask, each answer once, and gives back all that it said. */
const connect = (words, args = ['connect', 'shop', 'depot', 'link'], env = {}, on = () => {}) => new Promise((done, fail) => {
  const c = spawn(exe, args, { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '', BLOODLINE_HOME: join(work, 'home'), ...env } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  for (const o of [c.stdout, c.stderr]) o.on('data', (d) => {
    all += d;
    on(all);
    if (!/[>\]] $/.test(all)) return;
    const question = all.slice(since), known = words.findIndex(([about]) => question.includes(about));
    since = all.length;
    c.stdin.write((known < 0 ? '' : words.splice(known, 1)[0][1]) + '\n');
  });
  c.on('exit', () => { clearTimeout(limit); done(all); });
});

try {
  for (const [name, text] of Object.entries(FILES)) { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); }
  // First without the third app, by Enter alone, as most people will.
  const plain = await connect([['should shop send', 'Order'], ['Start it now', 'n']]);
  assert.match(plain, /From depot, does each Order go on to another app\? Enter for no, that's all/, plain);
  assert.match(plain, /^Done: every new Order of shop goes to depot, and what changes in it later too/m, plain);
  assert.equal(contract().then, undefined);
  // Then the same command adds it.
  const talk = await connect([['From depot, does', 'nowhere'], ['From depot, does', 'books'], ['Does it want a key', 'X-Api-Key'], ['Start it now', 'n']]);
  assert.match(talk, /there's no folder nowhere/, talk);
  assert.match(talk, /What books will get:/, talk);
  assert.match(talk, /shipmentNumber +@to\.number/, talk);
  let c = contract();
  assert.deepEqual(c.then.map((t) => [t.name, t.to.url, t.to.change.url, t.to.auth]), [['books', 'http://127.0.0.1:8023/invoices', 'http://127.0.0.1:8023/invoices/{@id}', 'X-Api-Key: {key}']], talk);
  assert.deepEqual(c.then[0].fields.map((r) => [r.to, r.status, r.from]), [['orderId', 'ok', ['id']], ['email', 'ok', ['email']], ['total', 'ok', ['total']], ['shipmentNumber', 'ok', ['@to.number']]], talk);
  assert.deepEqual(JSON.parse(readFileSync(join(work, 'shop/send-to-bloodline.ts'), 'utf8').match(/const used = (.*);/)[1]), { id: true, city: true, email: true, total: true });
  assert.match(await says('run', 'link'), /wants a key: write it in link\/then\/books\/key/);
  writeFileSync(join(work, 'link/then/books/key'), 'b-1\n');
  const again = await connect([['Start it now', 'n']]);
  assert.match(again, /^Done: every new Order of shop goes to depot and then to books/m, again);
  assert.deepEqual(contract(), c);
  said('connect asks in one line whether it goes on to a third app; the same command adds it later, proposes the shipment\'s number for the invoice, and the shop sends what both need');

  writeFileSync(join(work, 'one.json'), JSON.stringify({ id: 'x', email: 'x@example.com', city: 'Rome', total: 3 }));
  assert.deepEqual(JSON.parse(await says('try', 'link', 'one.json')), { to: { orderId: 'x', city: 'Rome' }, books: { orderId: 'x', email: 'x@example.com', total: 3, shipmentNumber: '(@to.number)' } });
  assert.match(await says('check', 'link'), /0 breaks \(!\), 0 to look at \(\?\)/);
  const typed = readFileSync(join(work, 'depot/shipment.ts'), 'utf8');
  writeFileSync(join(work, 'depot/shipment.ts'), typed.replace('number: string', 'code: string'));
  assert.match(await says('check', 'link'), /! books: shipmentNumber is made from @to\.number, which the app doesn't answer any more/);
  writeFileSync(join(work, 'depot/shipment.ts'), typed);
  said('try shows what each app would get, and check sees that the depot no longer answers with a number that the invoice needs');

  // An idea of an AI may have three apps: a stand-in, which costs nothing. Not on Windows, where a script can't stand in for a program.
  if (process.platform !== 'win32') {
    const type = (name, file) => ({ name, file, line: 1, quote: `export interface ${name}` });
    const way = (path) => ({ method: 'POST', path, file: 'server.ts', line: 1, quote: `app.post('${path}'` });
    const idea = { title: 'Every order becomes a shipment and an invoice with its number', why: 'Nobody types it three times.', from_app: 'shop', to_app: 'depot', from: type('Order', 'order.ts'), to: type('ShipmentIn', 'shipment.ts'), only: [], route: way('/shipments'), then: [{ app: 'books', to: type('InvoiceIn', 'invoice.ts'), route: way('/invoices') }] };
    mkdirSync(join(work, 'bin'));
    writeFileSync(join(work, 'bin/claude'), `#!${process.execPath}
const a = process.argv.slice(2), schema = a[a.indexOf('--json-schema') + 1];
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (schema.includes('"ideas"') && !schema.includes('"then"')) process.exit(9);
console.log(JSON.stringify({ is_error: false, subtype: 'success', total_cost_usd: 0.01, structured_output: schema.includes('"ideas"') ? { apps: [], note: '', ideas: [${JSON.stringify(idea)}] } : schema.includes('"rules"') ? { rules: [], route: { method: '', path: '' }, emit: { file: '', line: 1, quote: '', record: '', key: '' } } : { answers: [] } }));
`);
    chmodSync(join(work, 'bin/claude'), 0o755);
    for (const app of ['shop', 'depot', 'books']) writeFileSync(join(work, app, 'package.json'), JSON.stringify({ name: app }));
    const words = await connect([['A number to connect it', '1'], ['Write them?', 'n']], ['discover', 'shop', 'depot', 'books', '--agent', 'claude'], { PATH: join(work, 'bin'), HOME: work });
    assert.match(words, /shop {2}\u2192 {2}depot {2}\u2192 {2}books/, words);
    assert.match(words, /Order then becomes InvoiceIn of books/, words);
    const made = JSON.parse(readFileSync(join(work, 'home/shop-to-depot/contract.json'), 'utf8'));
    assert.deepEqual(made.then.map((t) => [t.name, t.to.url, t.fields.find((r) => r.to === 'shipmentNumber').from]), [['books', 'http://127.0.0.1:8023/invoices', ['@to.number']]], words);
    said('an idea of an AI goes on to the third app by itself, with the same questions about its values');
  }

  const shop = await start('shop'), depot = await start('depot');
  let books = await start('books'), b = await bloodline();
  await state('books', { key: 'b-1' });
  await buy('a');
  await settled(1);
  await whole(['a']);
  let now = await state('depot');
  assert.deepEqual(now.asked, [['POST', '/shipments', 'link:a', '', '']]);
  assert.deepEqual((await state('books')).asked, [['POST', '/invoices', 'link:a/books', 'b-1', '']]);
  // Of the depot's answer only the number is kept: who packed it is nobody's business here.
  const held = readdirSync(join(work, 'link')).filter((f) => f.startsWith('events.db')).map((f) => readFileSync(join(work, 'link', f), 'latin1')).join('');
  assert(held.includes('SH-0001') && !held.includes('Carla') && !held.includes('hush'));
  assert.match(await says('log', 'link', 'a'), /depot: delivered, try 1.*\n.*books: delivered, try 1.*\n.*delivered.*: depot, books/);
  said('an order makes a shipment and an invoice with its number, each request with a key of its own; only what the invoice uses is kept of the answer');

  // The books are off while orders come in, Bloodline is killed, and then they're back.
  await forget();
  await stop(books);
  for (const id of ['b1', 'b2', 'b3']) await buy(id);
  await until('three shipments that wait', async () => (await status()).latest.filter((r) => r.state === 'pending' && r.error.startsWith('books: ')).length === 3);
  assert.match(await says('status', 'link'), /3 pending, 1 sent, 0 failed\n3 of them are halfway through the destinations/);
  await stop(b);
  b = await bloodline();
  books = await start('books');
  await settled(4);
  await whole(['b1', 'b2', 'b3']);
  assert.deepEqual((await keys('depot')).sort(), ['POST link:b1', 'POST link:b2', 'POST link:b3']);
  said('while the books are away the shipments leave and the invoices wait, over a kill too; the depot is never asked twice');

  // Killed again and again, between the links and within them.
  await forget();
  await state('depot', { hold: 60 });
  await state('books', { hold: 60 });
  const many = Array.from({ length: 40 }, (_, i) => 'k' + i);
  for (const id of many) await buy(id);
  for (const n of [3, 12, 25]) {
    await until(n + ' invoices', async () => (await state('books')).rows.length >= 4 + n);
    await stop(b);
    b = await bloodline();
  }
  await settled(44);
  await whole(many);
  for (const app of ['depot', 'books']) {
    const times = new Map();
    for (const k of await keys(app)) times.set(k, (times.get(k) ?? 0) + 1);
    // At most those that were on their way at each of three kills.
    assert(times.size === 40 && [...times.values()].filter((n) => n > 1).length <= 24, JSON.stringify([...times]));
  }
  await state('depot', { hold: 0 });
  await state('books', { hold: 0 });
  said(`killed three times among 40 orders: one shipment and one invoice each, with ${(await keys('depot')).length} and ${(await keys('books')).length} requests`);

  // The books refuse one: the order stops there, by name, and what was made stays. Put right, it goes on from there.
  await forget();
  await state('books', { refuse: 'c1@example.com' });
  await buy('c1');
  await buy('c2');
  await settled(45, 1);
  await whole(['c2']);
  assert.match(await says('status', 'link'), /c1: books: the destination answered 422: c1@example\.com has no account/);
  const stopped = await says('log', 'link', 'c1');
  assert.match(stopped, /depot: delivered.*\n.*books: stopped, try 1.*the destination answered 422/);
  assert(!stopped.includes('example.com'), stopped);
  assert.equal((await of('depot', 'c1')).length, 1);
  await state('books', { refuse: '' });
  assert.match(await says('retry', 'link'), /1 failed events are pending again/);
  await settled(46);
  await whole(['c1']);
  assert.deepEqual((await keys('depot')).sort(), ['POST link:c1', 'POST link:c2']);
  said('a refused invoice stops its order, status and log say it was the books; put right, only the invoice goes');

  // Changed while it's stopped halfway: the later version changes the shipment and makes the invoice, and the earlier one is left behind.
  await forget();
  await state('books', { refuse: 'd@example.com' });
  await buy('d');
  await settled(46, 1);
  await state('books', { refuse: '' });
  await change('d', { city: 'Milan', total: 12 });
  await settled(47);
  await whole(['d']);
  assert.deepEqual([(await of('depot', 'd'))[0].city, (await of('books', 'd'))[0].total], ['Milan', 12]);
  assert.deepEqual(await keys('depot'), ['POST link:d', 'PATCH link:d#2']);
  assert.deepEqual((await keys('books')).slice(1), ['POST link:d#2/books']);
  // And one that has arrived everywhere: only who gets something else is asked.
  await forget();
  await change('d', { total: 15 });
  await settled(48);
  await change('d', { city: 'Turin' });
  await settled(49);
  assert.deepEqual([await keys('depot'), await keys('books')], [['PATCH link:d#4'], ['PATCH link:d#3/books']]);
  assert.deepEqual([(await of('depot', 'd'))[0].city, (await of('books', 'd'))[0].total], ['Turin', 15]);
  said('an order that changes while it\'s stopped halfway gets its shipment changed and its invoice made; later changes go only to the app that they concern');

  // The chain ends where it began: the shop gets the invoice's number, and that change is no news. Free orders get no invoice.
  await forget();
  c = contract();
  c.then[0].only = [{ value: 'total', is: 'greater', arg: '0' }];
  c.then.push({ name: 'order', to: { app: 'shop', type: 'order.ts:OrderPatch', method: 'PATCH', url: 'http://127.0.0.1:8021/orders/{id}' }, fields: [{ to: 'id', status: 'ok', required: true, kind: 'text', from: ['id'] }, { to: 'invoiceNumber', status: 'ok', required: true, kind: 'text', from: ['@books.number'] }] });
  writeFileSync(join(work, 'link/contract.json'), JSON.stringify(c, null, 2));
  await until('the new contract', () => log.includes('contract.json changed: from now on the new one is used'));
  await buy('e');
  await buy('free', { total: 0 });
  await settled(51);
  const e = (await state('shop')).rows.find((r) => r.id === 'e');
  assert.equal(e.invoiceNumber, (await of('books', 'e'))[0].number);
  assert.deepEqual([(await of('depot', 'free')).length, (await of('books', 'free')).length], [1, 0]);
  await new Promise((r) => setTimeout(r, 1500));
  await settled(51);
  assert.deepEqual((await state('shop')).asked, [['PATCH', '/orders/e', 'link:e/order', '', 'link']]);
  // An order from before that link changes: nothing is written into it for a link that it never had.
  await change('a', { city: 'Pisa' });
  await settled(52);
  assert.equal((await state('shop')).asked.length, 1);
  assert.match(await says('versions', 'link'), /books\.only: added.*\n.*order: added after books, order\.ts:OrderPatch of shop at PATCH/);
  said('a chain that ends in the shop doesn\'t go round, a condition leaves out one link and what needs its answer, and versions tells which links came');
  // The second part: the third app is a service on the internet. Everything is new but the ports.
  await Promise.all([...running].map(stop));
  log = '';
  for (const [name, text] of Object.entries(SECOND)) { mkdirSync(dirname(join(work, 'two', name)), { recursive: true }); writeFileSync(join(work, 'two', name), text); }
  const heard = [];
  const hook = createServer(async (q, r) => { let t = ''; for await (const p of q) t += p; heard.push(JSON.parse(t)); r.end(); });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  hook.unref();
  const ledgerRun = () => run(process.execPath, ['service.mjs'], 'two/ledger');
  const web = () => JSON.parse(readFileSync(join(work, 'two/web/contract.json'), 'utf8'));
  const webStatus = () => call(`http://127.0.0.1:${web().port}/status`);
  const webRun = async () => { const c = run(exe, ['run', 'two/web'], '.'); await until('bloodline', webStatus); return c; };
  const quiet = (sent, failed = 0) => until(`${sent} sent, ${failed} failed, nothing on its way back`, async () => { const { counts: n, back } = await webStatus(); return n.pending === 0 && n.sent === sent && n.failed === failed && (back?.counts.pending ?? 0) === 0; });
  const ledgerOf = async (id) => (await state('ledger')).rows.filter((r) => r.reference === id);
  const leave = async (id) => { const [s] = await of('depot', id); await call(`http://127.0.0.1:8022/shipments/${s.id}/leave`, 'POST', {}); return 'T-' + s.id; };
  const orderOf = async (id) => (await state('shop')).rows.find((r) => r.id === id);
  // The test is the person's browser: it opens the address and goes where the service sends it.
  const browser = () => { let opened = false; return (all) => { const page = /\n {2}(http:\S+\/authorize\S+)\n/.exec(all); if (page && !opened) { opened = true; fetch(page[1]).catch(() => {}); } }; };
  let ledger = ledgerRun();
  await until('the ledger', () => state('ledger'));
  const page = 'the number of a line to change', args = ['connect', 'two/shop', 'two/depot', 'two/web'];
  const online = await connect([[page, `lookup zone http://127.0.0.1:8022/zones/{city} zone`], [page, '3'], ['zone  text', '@zone'], [page, ''], [page, ''], ['Does it want a key', 'X-Api-Key'], ['should its Order in shop change too', 'y'], ['From depot, does', AT + '/openapi.json'],
    ['account  text', '-'], [page, `lookup account ${AT}/v1/accounts?email={email} data[]`], [page, '2'], ['account  text', '@account.id'], ['client id', 'person'], ['client secret', ''], ['Start it now', 'n']], args, {}, browser());
  assert(!online.includes('may lack'), online);
  assert.match(online, /Signed in at http:\/\/127\.0\.0\.1:8024\/token\. What it gave is in two\/web\/then\/\w+\/tokens/, online);
  let w = web();
  const third = w.then[0].name;
  assert.deepEqual([w.then[0].to.body, w.then[0].to.login.kind, w.then[0].to.url, w.back.url], ['form', 'authorization_code', AT + '/v1/invoices', 'http://127.0.0.1:8021/orders/{@key}'], online);
  assert.deepEqual(Object.fromEntries(w.then[0].fields.map((r) => [r.to, r.from[0]])), { reference: 'id', account: '@account.id', total: 'total', shipmentNumber: '@to.number', zone: undefined }, online);
  writeFileSync(join(work, 'two/web/key'), 'd-1\n');
  writeFileSync(join(work, 'two/web/tell'), `http://127.0.0.1:${hook.address().port}/x\n`);
  // A lookup on the server of one destination is for its own rules: another one has no business with its key.
  const mixed = structuredClone(w);
  Object.assign(mixed.then[0].fields.find((r) => r.to === 'zone'), { status: 'ok', from: ['@zone'] });
  writeFileSync(join(work, 'two/web/contract.json'), JSON.stringify(mixed));
  assert.match(await says('run', 'two/web'), /@zone is looked up on the server of depot, which gets its key only for its own rules/);
  w.tell = [{ form: 'json', file: 'tell' }];
  writeFileSync(join(work, 'two/web/contract.json'), JSON.stringify(w, null, 2));
  assert.match(await says('check', 'two/web'), /0 breaks \(!\)/);
  said('the third app is an online service: connect takes its description, a person signs in in the browser, and it asks for a form; a lookup there is one line on its page');

  const second = async (app) => { const c = run(process.execPath, ['--no-warnings', 'server.ts'], 'two/' + app); await until(app, () => state(app)); return c; };
  await second('shop');
  await second('depot');
  await state('depot', { key: 'd-1' });
  let bl = await webRun();
  await state('ledger', { slowDown: 1 });
  await buy('s1');
  await until('the ledger asked for rest', async () => (await webStatus()).latest.some((r) => r.error.startsWith(third + ': ') && /slow down|left alone/.test(r.error)));
  // Halfway: the shipment leaves, and the order says so though its invoice still waits.
  const code = await leave('s1');
  await until('the code in the order', async () => (await orderOf('s1')).trackingCode === code);
  assert.deepEqual([(await webStatus()).counts.sent, (await ledgerOf('s1')).length], [0, 0]);
  await quiet(1);
  const [i1] = await ledgerOf('s1'), [s1] = await of('depot', 's1');
  assert.deepEqual([i1.account, i1.shipmentNumber, i1.total, s1.zone], ['A-s1', s1.number, '10', 'Z-Rome']);
  let l = await state('ledger');
  assert.deepEqual([l.tooMany, l.early, l.bad, l.asked.map((a) => a[2])], [1, 0, [], [`web:s1/${third}`, `web:s1/${third}`]]);
  assert.equal((await state('depot')).asked.length, 1);
  said('it asks for two seconds of rest and gets them; meanwhile the shipment leaves and the order says so, though its invoice is still to come');

  // Over: what comes back changes the order, and that is no news for either app.
  await buy('s2');
  await quiet(2);
  const later = await leave('s2');
  await until('the code in the order', async () => (await orderOf('s2')).trackingCode === later);
  await change('s2', { total: 77 });
  await quiet(3);
  assert.equal((await ledgerOf('s2'))[0].total, '77');
  await new Promise((r) => setTimeout(r, 1500));
  await quiet(3);
  assert.deepEqual([(await state('shop')).asked.length, (await state('depot')).asked.length, (await state('ledger')).asked.length], [2, 2, 4]);
  said('once the chain is over a change comes back too, a later change reaches only the invoice, and nothing goes round');

  // The yes is taken back while Bloodline is off and orders wait.
  await stop(bl);
  await state('ledger', { tokens: {}, refresh: {} });
  bl = await webRun();
  await buy('s3');
  await quiet(3, 1);
  const told = await says('status', 'two/web');
  assert.match(told, new RegExp(`s3: ${third}: can't sign in at .*invalid_grant, the yes was taken back.*wants you to sign in, in the browser: run .bloodline connect. again on the same two as for two/web`), told);
  const alert = await until('somebody hears of it', () => heard.find((h) => h.what === 'stopped'));
  assert.match(alert.text, new RegExp(`The last one: ${third}: not signed in: a person has to sign in again`));
  assert(!/invalid_grant|s3|token/.test(JSON.stringify(heard)), JSON.stringify(heard));
  assert.equal((await of('depot', 's3')).length, 1);
  const signed = await connect([['Start it now', 'n']], args, {}, browser());
  assert.match(signed, /Signed in at/, signed);
  await says('retry', 'two/web');
  await quiet(4);
  assert.deepEqual([(await ledgerOf('s3')).length, (await state('depot')).asked.length], [1, 3]);
  said('when the service takes the yes back, status and the alert name it and say what to do; the same command signs in again, and only the invoice goes');

  // Each key and token went to the server that it belongs to, and nowhere else.
  l = await state('ledger');
  assert(l.heard.length > 6 && l.looked.length > 2 && l.heard.every((h) => /^Bearer at-\w+\|$/.test(h)), JSON.stringify(l.heard));
  const dep = (await state('depot')).heard;
  assert(dep.filter((h) => h === '|d-1').length >= 5 && dep.every((h) => h === '|d-1' || h === '|'), JSON.stringify(dep));
  assert((await state('shop')).heard.every((h) => h === '|'));
  const leaks = readdirSync(join(work, 'two/web'), { recursive: true }).map(String).filter((f) => !/(^|[\\/])(key|tokens)$/.test(f) && statSync(join(work, 'two/web', f)).isFile() && /at-\w{18}|rt-\w{18}|d-1\b/.test(readFileSync(join(work, 'two/web', f), 'latin1')));
  assert.deepEqual([leaks, /at-\w{18}|rt-\w{18}|d-1\b/.test(log)], [[], false]);
  if (process.platform !== 'win32') assert.equal(statSync(join(work, 'two/web/then', third, 'tokens')).mode & 0o777, 0o600);
  said('lookups included, the depot\'s key only ever went to the depot and the service\'s tokens only to the service; neither is in a contract, a queue or the log');
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
