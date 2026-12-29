// node demo/test-desk.mjs : an operator's day at the window. Three apps in a chain with a way back, a list, a folder of files, a database and a
// service that posts messages are connected with what its buttons do, and then everything that the page of an integration offers is
// pressed by the words on it: what stopped and why, its tries, giving it up, the numbers, a rule and the way back to the version before, the old
// records with their count, pause and end, who is told, and a test that is put in force in live. What the page says is held against what the
// apps have. It needs only Node, uses ports 8031 to 8037 and those from 8787 on, and deletes what it makes. First: blood build city.check.main -o city-check.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

// What the small apps are made with: routes, and rows in memory, which begin with those of `rows.json`.
const WEB = `import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
export type Request<P = unknown, A = unknown, B = unknown> = { params: P; answer?: A; body: B };
export interface Response<T> { sent?: T }
const routes: [string, RegExp, (req: any) => Promise<unknown>][] = [];
const add = (verb: string) => (path: string, does: (req: any) => Promise<unknown>) => { routes.push([verb, new RegExp('^' + path.replace(':id', '([^/]+)') + '$'), does]); };
export const app = { get: add('GET'), post: add('POST'), patch: add('PATCH') };
export const state: { rows: any[] } = { rows: existsSync('rows.json') ? JSON.parse(readFileSync('rows.json', 'utf8')) : [] };
export function repository<T extends { id: string }>() {
  return {
    async findById(id: string): Promise<T> { return { ...state.rows.find((r) => r.id === id) }; },
    async save(row: T): Promise<T> { state.rows = [...state.rows.filter((r) => r.id !== row.id), row]; return row; },
  };
}
export const listen = (port: number) => createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : undefined;
  for (const [verb, path, does] of routes) {
    const m = path.exec(req.url!.split('?')[0]);
    if (verb !== req.method || !m) continue;
    if (body?.customer && body.customer === process.env.REFUSES) { res.writeHead(422, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ message: 'customer: ' + body.customer + ' has no account' })); }
    res.writeHead(verb === 'POST' ? 201 : 200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(await does({ params: { id: decodeURIComponent(m[1] ?? '') }, body })));
  }
  res.writeHead(404); res.end();
}).listen(port, '127.0.0.1');
`;
const demo = dirname(fileURLToPath(import.meta.url)), exe = join(demo, '..', 'city-check' + (process.platform === 'win32' ? '.exe' : '')), work = realpathSync(mkdtempSync(join(tmpdir(), 'bloodline-desk-')));
const at = (...p) => join(work, ...p), write = (p, t) => { mkdirSync(dirname(at(p)), { recursive: true }); writeFileSync(at(p), t); };
/** An app that keeps one type of record: made, changed and listed. */
const app = (dir, port, type, fields, more) => {
  const low = type.toLowerCase(), all = [...fields, ...more], lines = (l, mark = ':') => l.map((f) => `  ${f.replace(':', mark)};\n`).join('');
  write(`${dir}/web.ts`, WEB);
  write(`${dir}/${low}.ts`, `export interface ${type}In {\n${lines(fields)}}\n\nexport interface ${type} extends ${type}In {\n  id: string;\n${lines(more)}}\n\nexport interface ${type}Patch {\n${lines(all.filter((f) => !f.startsWith('createdAt')), '?:')}}\n`);
  write(`${dir}/server.ts`, `import type { ${type}, ${type}In, ${type}Patch } from './${low}.ts';
import { app, listen, repository, state, type Request, type Response } from './web.ts';

const ${low}sRepository = repository<${type}>();

export async function create${type}(dto: ${type}In): Promise<${type}> {
  const ${low} = await ${low}sRepository.save({ id: String(state.rows.length + 1), number: '${low.slice(0, 2).toUpperCase()}-' + (1000 + state.rows.length), status: 'open', ...dto } as ${type});
  return ${low};
}

export async function change${type}(id: string, change: Partial<${type}>): Promise<${type}> {
  const ${low} = await ${low}sRepository.findById(id);
  Object.assign(${low}, change);
  await ${low}sRepository.save(${low});
  return ${low};
}

app.post('/${low}s', async (req: Request<{}, ${type}, ${type}In>, _res?: Response<${type}>) => create${type}(req.body));
app.get('/${low}s', async () => state.rows);
app.patch('/${low}s/:id', async (req: Request<{ id: string }, ${type}, ${type}Patch>) => change${type}(req.params.id, req.body));
const PORT = ${port};
listen(PORT);
`);
};
app('shop', 8031, 'Order', ['customer: string', 'email: string', 'city: string', "status: 'open' | 'paid' | 'shipped'", 'total: number'], ['createdAt: string']);
app('warehouse', 8032, 'Shipment', ['orderId: string', 'customer: string', 'city: string'], ['number: string', "status: 'open' | 'shipped'"]);
app('accounts', 8033, 'Invoice', ['orderId: string', 'customer: string', 'shipmentNumber: string', 'total: number'], ['number: string']);
app('crm', 8034, 'Customer', ['code: string', 'name: string', 'email: string', 'city: string'], ['createdAt: string']);
const OLD = 3000, ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
write('crm/rows.json', JSON.stringify(Array.from({ length: OLD }, (_, i) => ({ id: String(i + 1), code: `C-${10000 + i}`, name: `Customer ${i}`, email: `c${i}@example.test`, city: 'Roma', createdAt: ago(i < 40 ? i / 10 : i < 100 ? 20 : 40 + i % 900) }))));
write('inbox/orders-1.csv', 'code;customer;total\nA-1;Rossi;12.50\nA-2;Bianchi;8.00\n');
const schema = { type: 'object', required: ['id', 'customer', 'city'], properties: { id: { type: 'string' }, customer: { type: 'string' }, city: { type: 'string' }, total: { type: 'number' } } };
const answered = { 201: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } } };
write('billing.json', JSON.stringify({ openapi: '3.0.0', info: { title: 'Billing', version: '1' }, servers: [{ url: 'http://127.0.0.1:8036' }], paths: { '/payments': { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Payment' } } } }, responses: answered } } }, components: { schemas: { Payment: schema } } }));
const books = new DatabaseSync(at('ledger.db'));
books.exec('pragma busy_timeout = 5000; create table contacts(code text primary key, name text not null, email text, city text); create table entries(code text primary key, customer text, total real)');

const running = new Set(), said = (s) => console.log('ok  ' + s), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, cwd, env = {}, stdio = 'ignore') => { const c = spawn(cmd, args, { cwd: at(cwd), env: { ...process.env, ...env }, stdio }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const serve = (dir, refuses = '') => run(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-strip-types', 'server.ts'], dir, { REFUSES: refuses });
const post = async (url, body, headers = {}) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })).json().catch(() => null);
const rows = (port, what) => fetch(`http://127.0.0.1:${port}/${what}`).then((r) => r.json());

const real = [], live = createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; real.push([q.headers['x-api-key'], JSON.parse(t)]); r.writeHead(201, { 'content-type': 'application/json' }).end(t); });
const told = [], bell = createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; told.push(t); r.end('ok'); });
let now, eye, lines;
const open = () => { eye = run(exe, ['--window'], '.', { HOME: work, BLOODLINE_HOME: at('home'), PATH: dirname(process.execPath) }, ['pipe', 'pipe', 'inherit']); lines = createInterface({ input: eye.stdout })[Symbol.asyncIterator](); };
const tell = async (what = 'look') => { eye.stdin.write(what + '\n'); now = JSON.parse((await lines.next()).value); assert.doesNotMatch(now.notice, /^nothing to press/, what); return now; };
/** Waits for something, while the window goes on by itself as a real one does: what found the queue in use is tried again only then. */
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { const v = await test(); if (v) return v; if (eye) await tell(); if (Date.now() > end) assert.fail(`never happened: ${what}\n${JSON.stringify({ ...now, page_text: 0 }, null, 1)}\n${(await tell('read')).page_text.join('\n')}`); await wait(50); } };
/** Presses what begins with these words, as the page has them now. */
const press = (text) => tell('press ' + text);
/** All the words of the page. */
const page = async () => (await tell('read')).page_text;
/** Until the page has all of these lines: a whole line, or a pattern. */
const shows = (...all) => until(all.join(' and '), async () => { const text = await page(); return all.every((a) => a instanceof RegExp ? text.some((t) => a.test(t)) : text.includes(a)) && text; });
const lacks = async (...all) => { const text = await page(); for (const a of all) assert(!text.some((t) => a instanceof RegExp ? a.test(t) : t === a), `${a} is there:\n${text.join('\n')}`); };
const turn = async (name) => { const n = now.lines.findIndex((l) => l.replaceAll('\\', '/').endsWith('home/' + name)); assert(n >= 0, now.lines.join()); return tell('turn ' + n); };
const asked = (what) => until(what, async () => (await tell()).form ?? (now.ended && assert.fail(`it ended before ${what}: ${now.said.join('\n')}`)));
/** Answers what is asked until it's `done`; what `known` has no answer for gets the usual one. Each of `known` has to be asked. */
const through = async (known) => {
  const seen = [], left = new Set(Object.keys(known));
  for (;;) {
    const f = await asked('a question'), key = Object.keys(known).find((k) => left.has(k) && f.title.includes(k));
    if (process.env.TALK) console.log(`   ${f.kind}: ${f.title} [${f.usual}] ${key ? '=> ' + known[key] : ''}\n      ${f.note ?? ''} ${f.options.map((o) => o.say + '=' + o.name).join(' | ')}`);
    seen.push(f);
    if (f.kind === 'done') { assert.deepEqual([...left], []); return seen; }
    assert(seen.length < 60 && seen.at(-4)?.title !== f.title, seen.map((s) => s.title).join('\n'));
    if (key) left.delete(key);
    await tell('say ' + (key ? known[key] : f.kind === 'rules' || f.kind === 'value' ? '' : f.usual));
  }
};
/** The same for what is over with its last answer: the page of the integration comes back by itself, and says how it went. */
const settle = async (known) => {
  for (const [title, say] of Object.entries(known)) {
    const f = await asked(title);
    if (process.env.TALK) console.log(`   ${f.kind}: ${f.title}\n      ${f.note}\n      ${f.options.map((o) => o.say + '=' + o.name).join(' | ')}\n${await page().then((l) => l.join('\n'))}`);
    assert(f.title.includes(title), f.title);
    await tell('say ' + (typeof say === 'function' ? say(f, await page()) : say));
  }
  await until('its end', async () => (await tell()).page === '' || now.ended);
  if (now.ended) { assert(now.good, now.said.join('\n')); settle.said = now.said; await press('Back to it'); }
  return now.notice;
};
const connect = async (from, to, known) => {
  if (!(await page()).includes('Connect two apps')) await press('‹  Integrations');
  await press('Connect two apps');
  await tell('box 0 ' + from);
  await tell('box 1 ' + to);
  await tell('go');
  const seen = await through(known);
  if (process.env.TALK) console.log(await page());
  await press('Start it');
  if (process.env.TALK) console.log(now.notice, await page());
  return seen;
};

try {
  await new Promise((r) => bell.listen(8035, '127.0.0.1', r));
  await new Promise((r) => live.listen(8037, '127.0.0.1', r));
  open();
  await tell();
  assert.equal(now.lines.length, 0);
  serve('crm');
  await until('the crm', () => fetch('http://127.0.0.1:8034/').then(() => true, () => false));
  await connect(at('shop'), at('warehouse'), {
    'What warehouse will get': 'only', 'says whether': 'status', 'status is ..': 'paid', 'What does paid become': 'open', 'should its Order in shop': 'y', 'What shop will get': '4', 'What goes into status': 'status', 'go on to another app after warehouse': at('accounts'),
  });
  await connect(at('crm'), at('ledger.db'), { 'become in ledger': 'contacts', 'Write them': 'n', 'How often': '1s', 'there already go too': 'n' });
  await connect(at('inbox'), at('ledger.db'), { 'like this': '', 'become in ledger': 'entries', 'How often': '1s' });
  await connect(at('billing.json'), at('warehouse'), { 'does each new Payment': 'webhook', 'messages signed': 'none', 'want a key': 'X-Api-Key', 'The key': 's3cret-1' });
  assert.equal(now.lines.length, 4);
  said('four integrations connected and started: a chain of three apps with a way back, a list, a folder and a service that posts');

  // The orders of the shop: three that are paid, two that aren't, one that the warehouse refuses and one that the accounts refuse.
  serve('shop'); serve('warehouse', 'Nobody');
  let accounts = serve('accounts', 'Nowhere');
  for (const p of [8031, 8032, 8033, 8034]) await until('the apps', () => fetch(`http://127.0.0.1:${p}/`).then(() => true, () => false));
  const order = (customer, status = 'paid') => post('http://127.0.0.1:8031/orders', { customer, email: 'a@example.test', city: 'Roma', status, total: 12, createdAt: '2026-12-01T08:00:00Z' });
  for (const c of ['Rossi', 'Verdi', 'Neri']) await order(c);
  for (const c of ['Gallo', 'Costa']) await order(c, 'open');
  await turn('shop-to-warehouse');
  await shows('RUNNING', '3 DELIVERED', '2 left out');
  await order('Nobody'); await order('Nowhere');
  let text = await shows('2 STOPPED', '2 events stopped', 'Stopped before accounts. warehouse has it, and it goes on from here.');
  await press('Show the other one');
  await shows('Stopped before warehouse, so nobody has it.');
  assert.deepEqual((await rows(8033, 'invoices')).map((r) => r.customer).sort(), ['Neri', 'Rossi', 'Verdi']);
  said('seven orders: three went through all apps, two are left out, and the page says of the other two where they stopped and who has them');

  // One record: what happened to it, in order; then it's put right and sent again, and the other is given up with a reason.
  await press('What happened to it');
  text = await shows('Arrived', /^warehouse: delivered/, /^accounts: stopped/, /answered 422/);
  await press('Hide what happened');
  await press('2 STOPPED');
  await shows('Stopped lately');
  await press('2 left out');
  await shows('Left out lately', 'It goes only when status is paid');
  await press('2 left out');
  await lacks('Left out lately');
  await stop(accounts);
  accounts = serve('accounts');
  await until('the accounts', () => fetch('http://127.0.0.1:8033/').then(() => true, () => false));
  await press('Retry event');
  await shows('1 STOPPED', '4 DELIVERED');
  await until('the invoice', async () => (await rows(8033, 'invoices')).filter((r) => r.customer === 'Nowhere').length === 1);
  await lacks('What happened to it Retry');
  await press('Give it up');
  assert.match(await settle({ 'Why is it given up': 'typed in by hand' }), /given up/);
  await shows('1 given up', '0');
  await lacks('1 STOPPED');
  await press('1 given up');
  await shows('Given up lately', 'Typed in by hand');
  said('its tries stand in order; the one put right went on from where it stood, once, and the one given up keeps its reason');

  // What changes in the warehouse comes back on the same page.
  const [parcel] = await rows(8032, 'shipments');
  await fetch(`http://127.0.0.1:8032/shipments/${parcel.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"status":"shipped"}' });
  await shows('ON THE WAY BACK', '1 DELIVERED');
  assert.equal((await rows(8031, 'orders')).find((o) => o.id === parcel.orderId).status, 'shipped');
  said('a shipment that leaves is told back, with a count of its own');

  // A rule is changed, and the version before is put back in force after a look at what that changes.
  const contract = (dir) => JSON.parse(readFileSync(at('home', dir, 'contract.json'), 'utf8'));
  const city = (dir) => contract(dir).fields.find((f) => f.to === 'city');
  await press('More');
  await press('The rules');
  await tell('say ' + (await asked('the rules')).options.find((o) => o.name === 'city').say);
  await tell('say =Torino');
  await through({});
  await press('‹  Integrations');
  await turn('shop-to-warehouse');
  assert.equal(city('shop-to-warehouse').steps[0].arg, '"Torino"');
  await order('Bruni');
  await until('the changed rule', async () => (await rows(8032, 'shipments')).find((r) => r.customer === 'Bruni')?.city === 'Torino');
  await press('More'); await press('Versions');
  text = await shows(/^Version 2/, /^Version 1/, 'Put it back in force');
  assert(text.includes('city: always "Torino", it was city') && text.some((t) => /changed it$/.test(t)), text.join('\n'));
  await press('Put it back in force');
  await settle({ 'Put version 1': (f, p) => { assert(p.includes('city: city, it was always "Torino"'), p.join('\n')); return 'y'; } });
  assert.deepEqual(city('shop-to-warehouse').steps, []);
  await order('Greco');
  await until('the rule of before', async () => (await rows(8032, 'shipments')).find((r) => r.customer === 'Greco')?.city === 'Roma');
  said('a rule changed and used, and the version before put back in force after its difference was shown');

  // Who hears of it when something needs a person. The address is a secret, and stays off the page.
  await press('More');
  await press('Who is told');
  await settle({ 'Who should hear': 'http://127.0.0.1:8035/hook/s3cret', 'stay away first': '1s', 'without any event': '' });
  assert.equal(told.length, 1);
  await press('More');
  assert(!(await page()).some((t) => t.includes('s3cret')));
  await stop(accounts);
  await order('Longo');
  await shows('accounts takes nothing', /Bloodline goes on trying by itself. Is accounts running/, '1 PENDING', 'Waits before accounts. warehouse has it, and it goes on from here.');
  await until('the message about it', () => told.some((t) => t.includes('accounts')));
  accounts = serve('accounts');
  await until('the end of it', async () => (await page()).every((t) => t !== 'accounts takes nothing'));
  await until('the invoice that waited', async () => (await rows(8033, 'invoices')).filter((r) => r.customer === 'Longo').length === 1);
  said('who is told is set up in the window; an app that is away is told and shown at its gate, and the record that waited arrives once');

  // Another key, typed into a field that hides it.
  await press('‹  Integrations');
  await turn('billing-to-warehouse');
  await press('More'); await press('The key for warehouse');
  await settle({ 'key': 's3cret-2' });
  assert.equal(readFileSync(at('home/billing-to-warehouse/key'), 'utf8').trim(), 's3cret-2');
  assert(!(await page()).some((t) => t.includes('s3cret')));

  // The customers from before.
  await press('‹  Integrations');
  await turn('crm-to-ledger');
  await press('More');
  await press('Records from before');
  const kept = () => books.prepare('select count(*) as n from contacts').get().n;
  // Only those since a day, the narrowest first, while none is the usual answer: asked before the examples, and the yes names the count and the day.
  const week = ago(7).slice(0, 10), kinds = () => books.prepare('select code from contacts order by code').all().map((r) => r.code);
  const which = (say) => (f, p) => {
    assert(f.options[0].say === week && f.options[0].name === `The 40 since ${week}` && f.usual === 'n' && f.note.includes('createdAt') && f.options.some((o) => o.name === 'All 3000'), JSON.stringify(f));
    assert(!p.some((t) => t.includes('become:')), p.join('\n'));
    return say;
  };
  assert.match(await settle({ 'Which of these 3000': which('n') }), /^Nothing was changed/);
  await press('More'); await press('Records from before');
  await settle({ 'Which of these 3000': which(week), [`Send these 40 since ${week}`]: (f, p) => { assert(p.some((t) => /and 40 of them would go to ledger: 2960 aren't from that time, going by createdAt/.test(t)) && p.includes('The first 3 become:') && p.includes('    "code": "C-10000",'), p.join('\n')); return 'y'; } });
  await until('those of the week', () => kept() === 40);
  await until('their end', async () => (await page()).includes('40 DELIVERED') && !(await page()).some((t) => /^Records from before$/.test(t)));
  await wait(1200);
  assert.deepEqual(kinds(), Array.from({ length: 40 }, (_, i) => `C-${10000 + i}`));
  said('old records since a day: 40 of 3000 were chosen, and exactly those arrived');
  await press('More'); await press('Records from before');
  await settle({ 'Which of these 2960': 'all', 'Send these 2960': 'y' });
  await until('some of them', () => kept() > 60);
  await press('Pause');
  await shows('Records from before, paused', /^[\d,]+ of (about )?2,960 delivered. What is new still goes.$/);
  await wait(1500);
  const held = kept();
  await post('http://127.0.0.1:8034/customers', { code: 'NEW', name: 'New one', email: 'n@example.test', city: 'Roma', createdAt: new Date().toISOString() });
  await until('the new one', () => kept() === held + 1);
  assert(held < OLD, String(held));
  await press('Go on');
  await until('more of them', () => kept() > held + 20);
  await press('Call off the rest');
  await settle({ 'Call off': 'y' });
  await lacks('Pause', /^Records from before(, paused)?$/);
  await until('what was on its way', async () => (await page()).filter((t) => t === 'PENDING').length && !(await page()).some((t) => / PENDING$/.test(t)));
  const end = kept();
  await wait(1000);
  assert(end === kept() && end < OLD, `${end} ${kept()}`);
  said(`old records: counted and shown before the yes, held while a new one passed, let go on, and called off after ${end} of ${OLD}`);

  // A test and a live one of the integration that the service posts to.
  await press('‹  Integrations');
  await turn('billing-to-warehouse');
  await press('More');
  await press('A test and a live one');
  await settle({ 'deliver for real already': 'n', 'in live': 'http://127.0.0.1:8037', 'The key for warehouse, in live': 'live-s3cret', 'Make the live one': 'y' });
  assert.equal(now.lines.filter((l) => /billing-to-warehouse([\\/]live)?$/.test(l)).length, 2);
  await press('‹  Integrations');
  await turn('billing-to-warehouse/live');
  await shows('LIVE', /127\.0\.0\.1:8037/);
  await press('Start');
  await shows('RUNNING');
  await press('‹  Integrations');
  await turn('billing-to-warehouse');
  await shows('TEST', /127\.0\.0\.1:8032/);
  await lacks('LIVE');
  await press('More'); await press('The rules');
  await tell('say ' + (await asked('the rules')).options.find((o) => o.name === 'city').say);
  await tell('say =Pisa');
  await through({});
  await press('‹  Integrations');
  await turn('billing-to-warehouse');
  await shows("1 change isn't in live yet");
  assert.equal(city('billing-to-warehouse/live').steps.length, 0);
  await press('Put in force in live');
  await settle({ 'in force in live': (f, p) => { assert(p.some((t) => t.includes('Pisa')), p.join('\n')); return 'y'; } });
  await lacks("1 change isn't in live yet");
  assert.equal(city('billing-to-warehouse/live').steps[0].arg, '"Pisa"');
  const paid = { id: 'P-1', customer: 'Conti', city: 'Roma', total: 7 };
  await until('the payment in live', () => post(`http://127.0.0.1:${contract('billing-to-warehouse/live').port}/hooks/billing`, paid).then(() => real.length > 0, () => false));
  await wait(300);
  assert.deepEqual(real.map(([k, b]) => [k, b.customer, b.city]), [['live-s3cret', 'Conti', 'Pisa']]);
  assert(!(await rows(8032, 'shipments')).some((r) => r.customer === 'Conti'));
  said('a live one made of the test, with an address and a key of its own; the change shows as ahead of live until it is put in force there');

  // A file that is laid into the folder, and what is stopped.
  await press('‹  Integrations');
  await turn('inbox-to-ledger');
  await shows('2 DELIVERED', /files|folder/i);
  write('inbox/orders-2.csv', 'code;customer;total\nA-3;Verdi;3.00\n');
  await shows('3 DELIVERED');
  await press('Stop');
  await shows('NOT RUNNING', 'Start');
  await press('‹  Integrations');
  await shows('4', 'RUNNING', '1', 'OFFLINE');

  // Everything that was done here is in the trail, as done in the window, and no secret is.
  const trail = (dir) => readFileSync(at('home', dir, 'audit/trail.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const deeds = ['shop-to-warehouse', 'crm-to-ledger', 'billing-to-warehouse', 'billing-to-warehouse/live'].flatMap(trail);
  for (const what of ['connect', 'running', 'retry', 'drop', 'restore', 'tell', 'history', 'key', 'promote']) assert(deeds.some((l) => l.what === what), `${what} isn't in the trail: ${deeds.map((l) => l.what)}`);
  assert.deepEqual([...new Set(deeds.filter((l) => l.what !== 'running').map((l) => l.how))], ['window'], JSON.stringify(deeds, null, 1));
  assert(!JSON.stringify(deeds).includes('s3cret'));
  said(`${deeds.length} deeds in the trails, all of them done in the window`);
} finally {
  await Promise.all([...running].map(stop));
  books.close();
  bell.close();
  live.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
