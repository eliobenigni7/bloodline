// node tests/back.mjs : what changes in the destination comes back to the source, tested with real processes that are killed in between.
// First a shop and a depot that `connect` joins by itself, each writing a value that the other one's rules read, so that a change would go
// round for ever if Bloodline didn't know its own. Then the demo shop and warehouse: a shipment leaves, and its order says shipped.
// It needs FastAPI as the other demos do, uses ports 3001, 8001, 8005 to 8007 and two from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), demo = join(here, '..', 'demo'), exe = join(here, '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-back-'));

// What both small apps are made with: routes, and a file that survives a kill. `/test` sets what they do and tells what they were asked.
const WEB = `import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export type Request<P = unknown, A = unknown, B = unknown> = { params: P; answer?: A; body: B; key: string };
const routes: [string, RegExp, (req: any) => Promise<unknown>][] = [];
const add = (verb: string) => (path: string, does: (req: any) => Promise<unknown>) => { routes.push([verb, new RegExp('^' + path.replace(':id', '([^/]+)') + '$'), does]); };
export const app = { get: add('GET'), post: add('POST'), patch: add('PATCH') };
export const state: { asked: string[]; hold: number; key?: string; rows: any[]; seen: Record<string, unknown> } = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { asked: [], hold: 0, rows: [], seen: {} };
export const keep = () => { writeFileSync('state.new', JSON.stringify(state)); renameSync('state.new', 'state.json'); };
export function repository<T extends { id: string }>() {
  return {
    async findById(id: string): Promise<T> { const row = state.rows.find((r) => r.id === id); if (!row) throw new Error('no ' + id); return { ...row }; },
    async save(row: T): Promise<T> { state.rows = [...state.rows.filter((r) => r.id !== row.id), row]; keep(); return row; },
  };
}
// A worker that does its jobs after the answer: what a job saves doesn't belong to the request any more.
const jobs: (() => unknown)[] = [];
export const later = (job: () => unknown) => { jobs.push(job); return {}; };
setInterval(async () => { for (const job of jobs.splice(0)) await job(); }, 20);
export const listen = (port: number) => createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : undefined;
  if (req.url === '/test') { Object.assign(state, body); return res.end(JSON.stringify(state)); }
  const ours = !!req.headers['idempotency-key'], key = req.method + ' ' + req.headers['idempotency-key'];
  if (ours) state.asked.push(req.method + ' ' + req.url);
  if (ours && state.key && req.headers['x-api-key'] !== state.key) { res.writeHead(401); return res.end('who are you?'); }
  for (const [verb, path, does] of routes) {
    const m = path.exec(req.url!);
    if (verb !== req.method || !m) continue;
    try {
      const said = ours && verb === 'POST' && state.seen[key] || await does({ params: { id: decodeURIComponent(m[1] ?? '') }, body });
      if (ours && verb === 'POST') state.seen[key] = said;
      keep();
      if (ours && state.hold) await new Promise((r) => setTimeout(r, state.hold));
      res.writeHead(200, { 'content-type': 'application/json' });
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
  buyerName: string;
  city: string;
  status: 'open' | 'packed' | 'shipped';
  trackingCode?: string;
  /** Goes up with every save. */
  revision: number;
  parcelRevision?: number;
}

export interface OrderPatch {
  city?: string;
  status?: 'open' | 'packed' | 'shipped';
  trackingCode?: string;
  parcelRevision?: number;
}
`,
  'shop/server.ts': `import type { Order, OrderPatch } from './order.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const ordersRepository = repository<Order>();

export async function createOrder(dto: Order): Promise<Order> {
  const order = await ordersRepository.save({ ...dto, revision: 1 });
  return order;
}

export async function changeOrder(id: string, change: OrderPatch): Promise<Order> {
  const order = await ordersRepository.findById(id);
  Object.assign(order, change);
  order.revision += 1;
  await ordersRepository.save(order);
  return order;
}

app.post('/orders', async (req: Request<{}, Order, Order>) => createOrder(req.body));
app.get('/orders', async () => state.rows);
app.patch('/orders/:id', async (req: Request<{ id: string }, Order, OrderPatch>) => changeOrder(req.params.id, req.body));
const PORT = 8005;
listen(PORT);
`,
  'depot/web.ts': WEB,
  'depot/parcel.ts': `export interface ParcelIn {
  buyerName: string;
  city: string;
  orderRevision: number;
  orderStatus?: string;
}

export interface Parcel extends ParcelIn {
  id: string;
  status: 'waiting' | 'gone';
  trackingCode?: string;
  revision: number;
}
`,
  'depot/server.ts': `import type { Parcel, ParcelIn } from './parcel.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const parcelsRepository = repository<Parcel>();

export async function changeParcel(id: string, change: Partial<Parcel>): Promise<Parcel> {
  const parcel = await parcelsRepository.findById(id);
  Object.assign(parcel, change);
  parcel.revision += 1;
  await parcelsRepository.save(parcel);
  return parcel;
}

export interface Response<T> { sent?: T }
export async function addParcel(req: Request<{}, Parcel, ParcelIn>, _res?: Response<Parcel>): Promise<Parcel> {
  return parcelsRepository.save({ ...req.body, id: 'P/' + (state.rows.length + 1), status: 'waiting', revision: 1 });
}

app.post('/parcels', async (req: Request<{}, Parcel, ParcelIn>, res?: Response<Parcel>) => addParcel(req, res));
app.patch('/parcels/:id', async (req: Request<{ id: string }, Parcel, ParcelIn>) => changeParcel(req.params.id, req.body));
app.post('/parcels/:id/leave', async (req: Request) => changeParcel((req.params as any).id, { status: 'gone', trackingCode: 'T-' + (req.params as any).id }));
const PORT = 8006;
listen(PORT);
`,
};

const SHOP = 'http://127.0.0.1:8005', DEPOT = 'http://127.0.0.1:8006', running = new Set();
let log = '';
const run = (cmd, args, cwd, env = {}) => { const c = spawn(cmd, args, { cwd: join(work, cwd), env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-4000)}`); await wait(50); } };
const call = async (url, method = 'GET', body = undefined) => { const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); assert(r.ok, `${url} ${r.status}`); return r.json(); };
const state = (app, now) => call(app + '/test', 'POST', now ?? {});
const contract = (dir = 'link') => JSON.parse(readFileSync(join(work, dir, 'contract.json'), 'utf8'));
const status = (dir = 'link') => call(`http://127.0.0.1:${contract(dir).port}/status`);
const says = (...args) => { const r = spawnSync(exe, args, { cwd: work, encoding: 'utf8', input: 'y\ny\n' }); return r.stdout + r.stderr; };
const said = (s) => console.log('ok  ' + s);
const start = async (name) => { const c = run(process.execPath, ['--no-warnings', 'server.ts'], name); await until(name, () => state(name === 'shop' ? SHOP : DEPOT)); return c; };
const bloodline = async (dir = 'link') => { const b = run(exe, ['run', dir], '.'); await until('bloodline', () => status(dir)); return b; };
const buy = (id) => call(SHOP + '/orders', 'POST', { id, buyerName: `Buyer ${id}`, city: 'Rome', status: 'open' });
const order = async (id) => (await state(SHOP)).rows.find((r) => r.id === id);
const parcel = async (id) => (await state(DEPOT)).rows.find((r) => r.buyerName === `Buyer ${id}`);
const leaves = async (id) => { const p = await until('parcel ' + id, () => parcel(id)); return call(`${DEPOT}/parcels/${encodeURIComponent(p.id)}/leave`, 'POST', {}); };
const shipped = (id) => until(id + ' shipped', async () => { const o = await order(id); return o.status === 'shipped' && o.trackingCode === 'T-' + (await parcel(id)).id && o; });
const settled = (dir = 'link') => until('nothing under way', async () => { const s = await status(dir); return s.counts.pending + (s.back?.counts.pending ?? 0) === 0 && ['shop', 'depot'].every((a) => unsent(a).length === 0) && s; });
const unsent = (app) => { const d = join(work, app, 'bloodline-unsent'); return existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => /\.(event|refused)$/.test(f)) : []; };
const asked = async () => (await state(SHOP)).asked.length + (await state(DEPOT)).asked.length;
/** Waits until nothing moves, a while longer than any way round takes, and gives how often the two apps were asked. */
const calm = async () => { await settled(); const n = await asked(); await wait(1200); await settled(); assert.equal(await asked(), n, 'it goes on'); return n; };
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (words, apps = ['shop', 'depot', 'link']) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', ...apps], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  c.stdout.on('data', (d) => {
    all += d;
    if (!/[>\]] $/.test(all)) return;
    const question = all.slice(since), known = words.findIndex(([about]) => question.includes(about));
    since = all.length;
    const answer = known < 0 ? '' : words.splice(known, 1)[0][1];
    c.stdin.write((typeof answer === 'function' ? answer() : answer) + '\n');
  });
  c.on('exit', () => { clearTimeout(limit); done(all); });
});

try {
  for (const [name, text] of Object.entries(FILES)) { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); }
  // Enter alone, where the depot's code tells all that is needed: both ways, and it can start.
  for (const n of ['shop', 'depot']) cpSync(join(work, n), join(work, 'enter', n), { recursive: true });
  const plainly = await connect([['Start it now', 'n']], ['enter/shop', 'enter/depot', 'enter/link']);
  assert.match(plainly, /should its Order in shop change too\? \[Y\/n\]/, plainly);
  assert.match(plainly, /^Done: every new Order of shop goes to depot, .*\. What changes there comes back\..*\n.*\nStart it now\?|^Done: [^]*What changes there comes back\.[^]*Start it now\?/m, plainly);
  rmSync(join(work, 'enter'), { recursive: true });
  said('Enter alone gives both ways where the code tells all that is needed, and it can start');

  // The shop wants a key of its own, which has nothing to do with the depot's.
  const KEY = 'k-7f3a91';
  mkdirSync(join(work, 'link/back'), { recursive: true });
  writeFileSync(join(work, 'link/back/key'), KEY + '\n');
  const talk = await connect([['Does it want a key', ''], ['Does it want a key', 'X-Api-Key'], ['should shop send', 'order'], ['become in depot', 'parcel'], ['waiting becomes', 'packed'], ['gone becomes', 'shipped'], ['Start it now', 'n']]);
  assert(/^Done: every/m.test(talk), talk);
  assert.match(talk, /shop can take changes back, at PATCH \/orders\/\{@key\}\. depot knows its status, trackingCode, parcelRevision\./, talk);
  assert.equal(contract().back.url, SHOP + '/orders/{@key}');
  assert.deepEqual(contract().back.fields.filter((r) => r.status === 'ok').map((r) => [r.to, r.from]), [['status', ['status']], ['trackingCode', ['trackingCode']], ['parcelRevision', ['revision']]]);
  assert.equal(readFileSync(join(work, 'depot/server.ts'), 'utf8').match(/await sendToBloodline\.change\(parcel, String\(parcel\.id\)\);/g).length, 1);
  assert.match(says('check', 'link'), /^0 breaks/m);
  said('the endpoint that takes a change back is found, with what only the depot knows, and the place that changes a parcel');

  // One made before there was a way back: the same command offers it, and puts no line twice.
  const agreed = contract(), code = readFileSync(join(work, 'depot/server.ts'), 'utf8');
  writeFileSync(join(work, 'link/contract.json'), JSON.stringify({ ...agreed, back: null }));
  const again = await connect([['waiting becomes', 'packed'], ['gone becomes', 'shipped'], ['Does it want a key', 'X-Api-Key'], ['Start it now', 'n']]);
  assert.match(again, /When a Parcel of depot changes, should its Order in shop change too\?/, again);
  assert.deepEqual(contract(), agreed);
  assert.equal(readFileSync(join(work, 'depot/server.ts'), 'utf8'), code);
  said('the same command again offers the way back to an integration that has none');

  let s = await start('shop'), d = await start('depot'), b = await bloodline();
  await state(SHOP, { key: KEY });
  await buy('1');
  await leaves('1');
  await shipped('1');
  const first = await calm();
  assert.equal(first, 2);
  assert.equal((await parcel('1')).orderStatus, 'open');
  said('a parcel leaves and its order says shipped: two requests, though what came back changes values that go there');

  await call(SHOP + '/orders/1', 'PATCH', { city: 'Milan' });
  await until('moved', async () => { const p = await parcel('1'); return p.city === 'Milan' && p.orderStatus === 'shipped'; });
  assert.equal(await calm(), first + 1);
  // Back to what it was before Bloodline changed it: that's a change like any other.
  await call(SHOP + '/orders/1', 'PATCH', { status: 'open' });
  await until('open again', async () => (await parcel('1')).orderStatus === 'open');
  assert.equal(await calm(), first + 2);
  said('a change in the shop goes to the depot once, and none comes back for it');

  await call(DEPOT + '/test', 'POST', { rows: [...(await state(DEPOT)).rows, { id: 'own', buyerName: 'Buyer own', city: 'Bari', status: 'waiting', revision: 1 }] });
  await leaves('own');
  await until('left alone', () => /1 record changed there that Bloodline didn't deliver, and was left alone/.test(says('status', 'link')));
  assert.equal(await calm(), first + 2);
  assert.deepEqual((await status()).back.counts, { pending: 0, sent: 1, failed: 0 });
  said('a parcel that Bloodline never delivered is left alone and counted');

  // The depot has the parcel and doesn't answer yet; in the meantime it leaves, and Bloodline is killed.
  await state(DEPOT, { hold: 60000 });
  await buy('2');
  await leaves('2');
  await until('the news is there', () => /2 records changed there that Bloodline didn't deliver/.test(says('status', 'link')));
  assert.equal((await order('2')).status, 'open');
  await stop(b);
  await state(DEPOT, { hold: 1500 });
  b = await bloodline();
  await until('still waiting', () => /2 records changed there/.test(says('status', 'link')));
  await shipped('2');
  await state(DEPOT, { hold: 0 });
  assert.match(says('status', 'link'), /1 record changed there/);
  assert.equal((await state(DEPOT)).rows.filter((r) => r.buyerName === 'Buyer 2').length, 1);
  said('news that comes before the answer to the delivery waits for it, also when Bloodline is killed in between');

  // The shop has saved what came back and doesn't answer yet when Bloodline is killed: it is sent again, and is no news again.
  await buy('3');
  await until('parcel 3', () => parcel('3'));
  await settled();
  await state(SHOP, { hold: 60000 });
  await leaves('3');
  await shipped('3');
  await stop(b);
  await state(SHOP, { hold: 0 });
  const before = await asked();
  b = await bloodline();
  await until('sent again', async () => (await asked()) > before);
  assert.equal(await calm(), before + 1);
  said('killed between the change and its answer, Bloodline sends it again, and still none of it goes round');

  await stop(s);
  await stop(b);
  await leaves('own');
  const later = await call(DEPOT + '/parcels/' + encodeURIComponent((await parcel('3')).id) + '/leave', 'POST', {});
  b = await bloodline();
  await until('waits for the shop', async () => (await status()).back.counts.pending === 1);
  const ready = await until('not ready', async () => { const r = await fetch(`http://127.0.0.1:${contract().port}/ready`); return r.status === 503 && r.json(); });
  assert.deepEqual(ready.back, { pending: 1, stopped: 0 });
  assert.match(ready.why.join(), /^the source hasn't taken anything that comes back since/);
  await stop(b);
  s = await start('shop');
  b = await bloodline();
  await until('the last one', async () => (await order('3')).parcelRevision === later.revision);
  const ids = Array.from({ length: 20 }, (_, i) => 'n' + i);
  for (const id of ids.slice(0, 10)) await buy(id);
  await Promise.all(ids.slice(0, 5).map(leaves));
  await stop(b);
  await stop(d);
  for (const id of ids.slice(10)) await buy(id);
  d = await start('depot');
  b = await bloodline();
  await Promise.all(ids.slice(5, 15).map(leaves));
  await stop(s);
  s = await start('shop');
  await Promise.all(ids.slice(15).map(leaves));
  await stop(b);
  b = await bloodline();
  for (const id of ids) await shipped(id);
  await calm();
  assert.equal((await state(DEPOT)).rows.length, 24);
  assert.equal((await status()).counts.failed + (await status()).back.counts.failed, 0);
  said('the shop, the depot and Bloodline killed in turn: 20 orders, 20 parcels, and each order knows its own');

  // Refused, then sent again by hand; and a contract that changes while it runs.
  const now = contract();
  const heard = [], ear = createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; heard.push(JSON.parse(t)); r.end(); }).listen(8007, '127.0.0.1');
  writeFileSync(join(work, 'link/tell'), 'http://127.0.0.1:8007/T0P');
  const edit = (change) => { const c = { ...structuredClone(now), tell: [{ form: 'json', file: 'tell' }] }; change(c.back); writeFileSync(join(work, 'link/contract.json'), JSON.stringify(c)); };
  edit((k) => { k.url = SHOP + '/nowhere/{@key}'; });
  await until('taken up', () => log.includes('contract.json changed'));
  await wait(500);
  await buy('4');
  await leaves('4');
  await until('refused', async () => (await status()).back.counts.failed === 1);
  assert.match(says('status', 'link'), /^back: 0 pending, \d+ sent, 1 failed$/m);
  const its = encodeURIComponent((await parcel('4')).id), port = contract().port;
  const told = await until('somebody hears of it', () => heard.find((h) => h.what === 'stopped' && h.state === 'trouble'));
  assert.deepEqual([told.integration, told.way, told.count], ['link', 'back', 1]);
  assert.match(told.text, /^link, on the way back: 1 event has stopped and needs you\. The last one: the destination answered 404/);
  assert.match(says('log', 'link', '--state', 'stopped'), new RegExp(`  back  ${its}  stopped, 1 try, .*, version \\d+: the destination answered 404`));
  assert.match(says('log', 'link', '4'), /delivered[^]*  back  [^]*stopped/);
  assert.deepEqual((await call(`http://127.0.0.1:${port}/health`)).back, { pending: 0, stopped: 1 });
  const numbers = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
  assert(numbers.includes('bloodline_events{integration="link",way="back",state="stopped"} 1\n') && numbers.includes('bloodline_events{integration="link",state="stopped"} 0\n'), numbers);
  assert.equal(numbers.match(/# TYPE bloodline_events gauge/g).length, 1);
  assert.match(says('versions', 'link'), /back\.url: "http:\/\/127\.0\.0\.1:8005\/nowhere/);
  edit(() => {});
  await wait(500);
  assert.match(says('retry', 'link', (await parcel('4')).id), /There is one on the way back: add --back/);
  assert.match(says('retry', 'link', (await parcel('4')).id, '--back'), /^1 event is in the queue again/m);
  await shipped('4');
  assert.equal((await until('well again', () => heard.find((h) => h.state === 'well'))).way, 'back');
  ear.close();
  ear.closeAllConnections();
  writeFileSync(join(work, 'parcel.json'), JSON.stringify({ status: 'gone', trackingCode: 'x', revision: 7 }));
  assert.deepEqual(JSON.parse(says('try', 'link', 'parcel.json', '--back')), { status: 'shipped', trackingCode: 'x', parcelRevision: 7 });
  said('a change that is refused stops, somebody hears of it, log, health and metrics have it, and it goes again; the running process takes up a changed way back');

  // Told to stop while the shop takes its time over a change: that one is finished, and neither lost nor sent twice.
  await calm();
  await state(SHOP, { hold: 1500 });
  const asks = await asked();
  const third = await leaves('3');
  await until('on its way', async () => (await asked()) === asks + 1);
  const ended = new Promise((r) => b.once('exit', r));
  b.kill('SIGTERM');
  assert.equal(await ended, 0);
  await state(SHOP, { hold: 0 });
  b = await bloodline();
  assert.equal(await calm(), asks + 1);
  assert.equal((await order('3')).parcelRevision, third.revision);
  said('told to stop, it finishes the change that is on its way back');

  // The proof that this is what stops it: the same apps, with senders that don't mark what Bloodline changed.
  const senders = ['shop', 'depot'].map((a) => join(work, a, 'send-to-bloodline.ts')), good = senders.map((f) => readFileSync(f, 'utf8'));
  await calm();
  await Promise.all([s, d].map(stop));
  senders.forEach((f, i) => { const bad = good[i].replace('=== true', '=== null'); assert.notEqual(bad, good[i]); writeFileSync(f, bad); });
  [s, d] = [await start('shop'), await start('depot')];
  const still = await asked();
  await buy('5');
  await leaves('5');
  await until('it goes round until it is stopped', async () => { const v = await status(); return v.counts.failed + v.back.counts.failed === 1; });
  assert((await asked()) > still + 15);
  await Promise.all([s, d].map(stop));
  senders.forEach((f, i) => writeFileSync(f, good[i]));
  [s, d] = [await start('shop'), await start('depot')];
  says('retry', 'link');
  await calm();
  said('without that mark the same change goes round until Bloodline stops it; with it back, it ends by itself');

  // Many changes on one side, and a few on both, are what an app may do.
  await buy('8');
  await until('parcel 8', () => parcel('8'));
  for (let i = 0; i < 60; i++) await call(SHOP + '/orders/8', 'PATCH', { city: 'Rome ' + i });
  await until('the last city', async () => (await parcel('8')).city === 'Rome 59');
  for (let i = 0; i < 4; i++) {
    const p = await leaves('8');
    await until('back', async () => (await order('8')).parcelRevision === p.revision);
    await call(SHOP + '/orders/8', 'PATCH', { city: 'Bari ' + i });
    await until('there', async () => (await parcel('8')).city === 'Bari ' + i);
  }
  await calm();
  const failed = async () => { const v = await status(); return v.counts.failed + v.back.counts.failed; };
  assert.equal(await failed(), 0);
  said('60 changes on one side and 4 in turn on each go through');

  // Both apps save in a job, after they have answered, and each save brings a new value: the mark is lost.
  await Promise.all([s, d].map(stop));
  const servers = [['shop', 'changeOrder'], ['depot', 'changeParcel']], plain = servers.map(([a]) => readFileSync(join(work, a, 'server.ts'), 'utf8'));
  const inJobs = (how) => servers.forEach(([a, does], i) => {
    const from = `=> ${does}(req.params.id, req.body)`, text = plain[i].replace(from, `=> later(${how(`() => ${does}(req.params.id, req.body)`)})`).replace('import { app,', "import { AsyncResource } from 'node:async_hooks';\nimport { app, later,");
    assert(text.includes('=> later('));
    writeFileSync(join(work, a, 'server.ts'), text);
  });
  inJobs((job) => job);
  [s, d] = [await start('shop'), await start('depot')];
  const from = await asked();
  await buy('6');
  await leaves('6');
  await until('on its way round', async () => (await asked()) > from + 6);
  await stop(b);
  b = await bloodline();
  await until('stopped', async () => (await failed()) > 0);
  const spent = (await calm()) - from;
  // The request that the kill cut short is sent again, and may start a second round beside the first: that stops at the same count.
  assert(spent >= 18 && spent <= 30, `${spent} requests`);
  const halted = await failed();
  const why = says('status', 'link');
  assert.match(why, /going round: 6 of shop and P\/\d+ of depot changed each other 20 times within an hour, so it stops here\. What keeps changing: revision of shop, revision of depot\./, why);
  await buy('9');
  await until('parcel 9', () => parcel('9'));
  assert.equal(await failed(), halted);
  said(`two apps that save after they have answered go round for ${spent} requests, a restart included, and stop with the reason; other orders go on`);

  // The job takes along what it was asked in.
  await calm();
  await Promise.all([s, d].map(stop));
  inJobs((job) => `AsyncResource.bind(${job})`);
  [s, d] = [await start('shop'), await start('depot')];
  assert.match(says('retry', 'link'), new RegExp(`^${halted} failed events`, 'm'));
  const kept = await calm();
  await leaves('6');
  await until('back once', async () => (await asked()) > kept && (await order('6')).parcelRevision > 1);
  assert.equal(await calm(), kept + 1);
  assert.equal(await failed(), 0);
  said('with a job that keeps the mark the same apps are quiet, and `retry` lets the order go on');
  await Promise.all([s, d, b].map(stop));


  // Bloodline reads the shop's list instead, so nothing in the shop marks what came back: the depot's mark ends it.
  servers.forEach(([a], i) => writeFileSync(join(work, a, 'server.ts'), a === 'shop' ? plain[i].replace(/^.*sendToBloodline.*\n/gm, '') : plain[i]));
  mkdirSync(join(work, 'read/back'), { recursive: true });
  cpSync(join(work, 'link/back/key'), join(work, 'read/back/key'));
  writeFileSync(join(work, 'read/contract.json'), JSON.stringify({ ...contract(), start: { by: 'poll', every: '1s', url: SHOP + '/orders', key: 'id' } }));
  [s, d, b] = [await start('shop'), await start('depot'), await bloodline('read')];
  await wait(1500);
  const looked = await asked();
  await buy('10');
  await leaves('10');
  await shipped('10');
  await wait(4000);
  assert.equal(await asked(), looked + 3);
  assert.deepEqual([(await status('read')).counts, (await status('read')).back.counts], [{ pending: 0, sent: 2, failed: 0 }, { pending: 0, sent: 1, failed: 0 }]);
  // Without the value that every save changes, Bloodline knows what it wrote itself.
  const calmer = JSON.parse(readFileSync(join(work, 'read/contract.json'), 'utf8'));
  calmer.fields = calmer.fields.map((r) => r.to === 'orderRevision' ? { ...r, from: [], steps: [{ op: 'const', arg: '1' }] } : r);
  writeFileSync(join(work, 'read/contract.json'), JSON.stringify(calmer));
  await wait(2500);
  const quiet = await asked();
  await buy('11');
  await leaves('11');
  await shipped('11');
  await wait(3000);
  assert.equal(await asked(), quiet + 2);
  await call(SHOP + '/orders/11', 'PATCH', { status: 'open' });
  await wait(2500);
  assert.equal(await asked(), quiet + 3);
  assert.equal((await parcel('11')).orderStatus, 'open');
  // Killed after the shop saved what came back, and before the next look.
  await state(SHOP, { hold: 60000 });
  await buy('12');
  await leaves('12');
  await shipped('12');
  await stop(b);
  await state(SHOP, { hold: 0 });
  b = await bloodline('read');
  await until('sent again', async () => (await asked()) === quiet + 6);
  await wait(3000);
  assert.equal(await asked(), quiet + 6);
  assert.equal((await parcel('12')).orderStatus, 'open');
  said('with a shop whose list is read, what came back is known by its values, or goes to the depot once more and ends there');
  await Promise.all([s, d, b].map(stop));
  assert(!(log + readFileSync(join(work, 'link/contract.json')) + says('status', 'link')).includes(KEY));

  // The demo apps. The shop's routes are written by hand and still found; the warehouse saves with plain SQL, so the line where a shipment
  // has changed is pointed at.
  for (const n of ['storefront', 'warehouse']) cpSync(join(demo, n), join(work, n), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
  const WEB_SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001';
  const lead = [
    ['client_reference  ', 'orderNumber'], ['site_code  ', '=VR2'], ['service  ', '=ECO'], ['release_date  ', 'paidAt'], ['time zone', 'Europe/Rome'], ['AT becomes', 'AUT'],
    ['rows[].article_code  ', 'upper lines[].sku'], ['rows[].description  ', 'lines[].title'], ['declared_value.amount  ', 'totalCents'],
  ];
  // Only what the warehouse requires is answered; about the way back, Enter. The integration runs, and nothing in it waits for a line.
  const enter = await connect([...lead, ['Start it now', 'n']], ['storefront', 'warehouse', 'goods']);
  assert.match(enter, /should its Order in storefront change too\? You'd have to say the line of warehouse where a Shipment changes, which its code doesn't tell me\. \[y\/N\]/, enter);
  assert.match(enter, /^Done: every new Order of storefront goes to warehouse\. The integration/m, enter);
  assert.match(enter, /Start it now\?/);
  assert.equal(contract('goods').back, null);
  assert.deepEqual((await (async () => { const p = await bloodline('goods'), v = await status('goods'); await stop(p); return v; })()).counts.failed, 0);
  // A yes without the line: the way there still doesn't wait, and whoever asks hears what is missing.
  const halfway = await connect([['change too?', 'y'], ['Start it now', 'n']], ['storefront', 'warehouse', 'goods']);
  const missing = /othing comes back (yet: |until you )put goods\/back\/send_to_bloodline\.py into warehouse, and where a Shipment has changed there, call send_to_bloodline\(shipment, str\(shipment\.id\), change=True\)/;
  assert(missing.test(halfway) && /Start it now\?/.test(halfway), halfway);
  assert.match(says('check', 'goods'), missing);
  assert.match(says('status', 'goods'), missing);
  const chat = await connect([
    ['The line, and what holds it there', () => `main.py:${readFileSync(join(work, 'warehouse/main.py'), 'utf8').split('\n').indexOf('    return shipped') + 1} shipped`], ['Start it now', 'n'],
  ], ['storefront', 'warehouse', 'goods']);
  said('where the code lacks a line, Enter alone leaves the way back out and the integration runs; with a yes it runs too, and connect, status and check say which line is missing');
  assert.doesNotMatch(says('status', 'goods') + says('check', 'goods'), missing);
  assert.match(chat, /^Done: every new Order of storefront goes to warehouse\. What changes there comes back\./m, chat);
  assert.match(halfway, /storefront can take changes back, at PATCH \/orders\/\{@key\}\. warehouse knows its status\./, halfway);
  assert.deepEqual(contract('goods').back.fields[0].steps[0].cases, [{ is: 'to_prepare', then: '', leave: true }, { is: 'shipped', then: 'shipped' }]);
  assert.deepEqual([contract('goods').back.from, contract('goods').back.type, contract('goods').back.url], ['models.py:Shipment', 'src/types.ts:OrderChange', WEB_SHOP + '/orders/{@key}']);
  assert.match(readFileSync(join(work, 'warehouse/main.py'), 'utf8'), /\n    send_to_bloodline\(shipped, str\(shipped\.id\), change=True\)\n    return shipped\n/);
  assert.match(says('check', 'goods'), /^0 breaks/m);
  // As for somebody who wrote `back` by hand: the sender for the other app is made when it's missing.
  rmSync(join(work, 'goods/back/send_to_bloodline.py'));
  assert.match(says('sender', 'goods'), /wrote goods\/back\/send_to_bloodline\.py/);
  const shop = async () => { const p = run(process.execPath, ['--no-warnings', 'src/server.ts'], 'storefront', { PORT: '3001', DATABASE_PATH: 'demo.db' }); await until('the shop', () => call(WEB_SHOP + '/health')); return p; };
  const warehouse = async () => { const p = run('python', ['-B', 'main.py'], 'warehouse', { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') }); await until('the warehouse', () => call(WH + '/health')); return p; };
  [s, d, b] = [await shop(), await warehouse(), await bloodline('goods')];
  const bought = async (n) => (await call(WEB_SHOP + '/checkout', 'POST', JSON.parse(readFileSync(join(here, 'expected', `order-${n}.json`), 'utf8')))).id;
  const ship = async (id) => { const { orderNumber } = await call(`${WEB_SHOP}/orders/${id}`); const [x] = await until('a shipment', async () => { const l = await call(`${WH}/shipments?client_reference=${orderNumber}`); return l.length && l; }); await call(`${WH}/shipments/${x.id}/ship`, 'POST', {}); };
  const marked = (id) => until('the order says shipped', async () => (await call(`${WEB_SHOP}/orders/${id}`)).status === 'shipped');
  const one = await bought(1), two = await bought(2);
  // A shipment that changes before it leaves says nothing that the shop knows: it's left alone and counted, and stops nothing.
  await settled('goods');
  const early = await call(`${WH}/shipments`, 'GET').then((l) => l[0]);
  assert.equal((await fetch(`http://127.0.0.1:${contract('goods').port}/back`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': String(early.id), 'bloodline-version': '1' }, body: JSON.stringify({ status: early.status }) })).status, 202);
  await until('left alone', () => /^back: 0 pending, 0 sent, 0 failed, 1 left alone since the source has nothing for what changed$/m.test(says('status', 'goods')));
  await ship(one);
  await marked(one);
  assert.equal((await call(`${WEB_SHOP}/orders/${two}`)).status, 'paid');
  await stop(s);
  await stop(b);
  s = await shop();
  await ship(two);
  await stop(d);
  d = await warehouse();
  b = await bloodline('goods');
  await marked(two);
  // The forward contract has no endpoint for changes: had what came back been taken for news, it would have stopped here.
  await wait(1000);
  // The warehouse, too, knows what Bloodline asks of it from what others do.
  const three = await bought(1), { orderNumber } = await call(`${WEB_SHOP}/orders/${three}`);
  const [x] = await until('a third shipment', async () => { const l = await call(`${WH}/shipments?client_reference=${orderNumber}`); return l.length && l; });
  assert((await fetch(`${WH}/shipments/${x.id}/ship`, { method: 'POST', headers: { 'bloodline-echo': 'goods-back' } })).ok);
  await wait(1000);
  assert.equal((await status('goods')).back.counts.sent, 2);
  assert(!says('status', 'goods').includes('left alone'));
  await ship(three);
  await marked(three);
  const end = await status('goods');
  assert.deepEqual([end.counts, end.back.counts], [{ pending: 0, sent: 3, failed: 0 }, { pending: 0, sent: 3, failed: 0 }]);
  said('the demo shop and warehouse: a shipment leaves and its order says shipped, also with Bloodline off meanwhile');
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
