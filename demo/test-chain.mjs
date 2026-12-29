// node demo/test-chain.mjs : one order through three apps. `connect` joins a shop to a depot and goes on to the books, whose invoice carries
// the number that the depot gave the shipment. It tests that every link is delivered once though processes are killed between them and the books are
// away, that a refused link stops the order by name and goes on when it's put right, what a change does halfway and later, and that a chain which
// ends in the shop doesn't go round. It needs only Node, uses ports 8021 to 8023 and one from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
export const state: { asked: string[][]; hold: number; key: string; refuse: string; rows: any[]; seen: Record<string, unknown> } = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { asked: [], hold: 0, key: '', refuse: '', rows: [], seen: {} };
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
  const key = String(req.headers['idempotency-key'] ?? ''), known = req.method + ' ' + key;
  if (key) { state.asked.push([req.method!, req.url!, key, String(req.headers['x-api-key'] ?? ''), String(req.headers['bloodline-echo'] ?? '')]); keep(); }
  if (key && state.key && req.headers['x-api-key'] !== state.key) { res.writeHead(401); return res.end('who are you?'); }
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

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-chain-'));
const PORTS = { shop: 8021, depot: 8022, books: 8023 }, running = new Set();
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
const connect = (words, args = ['connect', 'shop', 'depot', 'link'], env = {}) => new Promise((done, fail) => {
  const c = spawn(exe, args, { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '', BLOODLINE_HOME: join(work, 'home'), ...env } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  for (const o of [c.stdout, c.stderr]) o.on('data', (d) => {
    all += d;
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
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
