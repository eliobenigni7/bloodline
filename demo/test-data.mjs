// node demo/test-data.mjs : files, databases and mail as the ends of an integration, with real processes that are killed in between.
// CSV files in a folder become parcels of a depot; orders of a shop become rows in SQLite and PostgreSQL, lines of a file and messages; and
// rows of a table become parcels. With names after it, only those parts: tables, lines, mail, chain, files, rows. It needs Node 22.18 or later, uses ports 8021 to 8025 and 8831 to 8839, and deletes what it makes.
// PostgreSQL is the one that POSTGRES_URL names, if there is one: it works in a new schema there with two roles of its own, and deletes both.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { createServer as createTlsServer } from 'node:tls';
import { DatabaseSync } from 'node:sqlite';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// What both small apps are made with: routes, and a file that survives a kill. A repeated request gets the first answer again.
const WEB = `import { createServer } from 'node:http';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export type Request<P = unknown, A = unknown, B = unknown> = { params: P; answer?: A; body: B };
const routes: [string, RegExp, (req: any) => Promise<unknown>][] = [];
const add = (verb: string) => (path: string, does: (req: any) => Promise<unknown>) => { routes.push([verb, new RegExp('^' + path.replace(':id', '([^/]+)') + '$'), does]); };
export const app = { get: add('GET'), post: add('POST'), patch: add('PATCH') };
export const state: { rows: any[]; made: any[]; seen: Record<string, unknown> } = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { rows: [], made: [], seen: {} };
const keep = () => { writeFileSync('state.new', JSON.stringify(state)); renameSync('state.new', 'state.json'); };
export function repository<T extends { id: string }>() {
  return {
    async findById(id: string): Promise<T> { const row = state.rows.find((r) => r.id === id); if (!row) throw new Error('no ' + id); return { ...row }; },
    async save(row: T): Promise<T> { state.rows = [...state.rows.filter((r) => r.id !== row.id), row]; state.made.push(row); keep(); return row; },
  };
}
export const listen = (port: number) => createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : undefined;
  const key = req.headers['idempotency-key'] as string | undefined;
  for (const [verb, path, does] of routes) {
    const m = path.exec(req.url!);
    if (verb !== req.method || !m) continue;
    const said = key && state.seen[key] || await does({ params: { id: decodeURIComponent(m[1] ?? '') }, body });
    if (key) { state.seen[key] = said; keep(); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(said));
  }
  res.writeHead(404);
  res.end();
}).listen(port, '127.0.0.1');
`;
const FILES = {
  'shop/web.ts': WEB,
  'shop/order.ts': `export interface Order {
  id: string;
  code: string;
  customer: string;
  email: string;
  city?: string;
  total: number;
  paid: boolean;
  /** Goes up with every save. */
  revision: number;
}
`,
  'shop/server.ts': `import type { Order } from './order.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const ordersRepository = repository<Order>();

export async function createOrder(dto: Order): Promise<Order> {
  const order = await ordersRepository.save({ ...dto, revision: 1 });
  return order;
}

export async function changeOrder(id: string, change: Partial<Order>): Promise<Order> {
  const order = await ordersRepository.findById(id);
  Object.assign(order, change);
  order.revision += 1;
  await ordersRepository.save(order);
  return order;
}

app.post('/orders', async (req: Request<{}, Order, Order>) => createOrder(req.body));
app.get('/orders', async () => state.rows);
app.patch('/orders/:id', async (req: Request<{ id: string }, Order, Partial<Order>>) => changeOrder(req.params.id, req.body));
const PORT = 8021;
listen(PORT);
`,
  'depot/web.ts': WEB,
  'depot/parcel.ts': `export interface ParcelIn {
  code: string;
  customer: string;
  city?: string;
  total: number;
}

export interface Parcel extends ParcelIn {
  id: string;
}
`,
  'depot/server.ts': `import type { Parcel, ParcelIn } from './parcel.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const parcelsRepository = repository<Parcel>();

app.post('/parcels', async (req: Request<{}, Parcel, ParcelIn>) => parcelsRepository.save({ ...req.body, id: String(state.made.length + 1) }));
app.patch('/parcels/:id', async (req: Request<{ id: string }, Parcel, ParcelIn>) => parcelsRepository.save({ ...req.body, id: req.params.id }));
app.get('/parcels', async () => state.made);
const PORT = 8022;
listen(PORT);
`,
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), exe = join(root, 'bloodline' + (process.platform === 'win32' ? '.exe' : ''));
const work = mkdtempSync(join(tmpdir(), 'bloodline-data-')), running = new Set(), logs = {}, SECRET = 's3cret/@:é?';
const SHOP = 'http://127.0.0.1:8021', DEPOT = 'http://127.0.0.1:8022';
const at = (...p) => join(work, ...p), read = (p) => readFileSync(at(p), 'utf8'), write = (p, text) => { mkdirSync(dirname(at(p)), { recursive: true }); writeFileSync(at(p), text); };
const run = (cmd, args, cwd = '.', name = '') => { const c = spawn(cmd, args, { cwd: at(cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { logs[name] = (logs[name] ?? '') + d; }); running.add(c); return c; };
const kill = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const node = (dir) => run(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-strip-types', 'server.ts'], dir, dir);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 30000) => { let last; for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch (e) { last = e; } if (Date.now() > end) throw new Error(`never happened: ${what}\n${last ?? ''}\n${Object.entries(logs).map(([k, v]) => `${k}: ${v.slice(-1500)}`).join('\n')}`); await wait(60); } };
const get = async (url) => (await fetch(url)).json();
const send = async (method, url, body) => { const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); assert(r.ok, t); return JSON.parse(t); };
const contract = (dir) => JSON.parse(read(`${dir}/contract.json`));
const edit = (dir, change) => { const c = contract(dir); change(c); writeFileSync(at(dir, 'contract.json'), JSON.stringify(c, null, 2)); };
const status = async (dir) => get(`http://127.0.0.1:${contract(dir).port}/status`);
const asks = (...args) => { const r = spawnSync(exe, args, { cwd: work, encoding: 'utf8', input: '' }); return { code: r.status, text: r.stdout + r.stderr }; };
const said = (s) => console.log('ok  ' + s);
/** An integration as a process that can be killed and started again. */
const link = (dir) => { let c; return { start: async () => { c = run(exe, ['run', dir], '.', dir); await until(`${dir} to answer`, () => status(dir)); }, kill: () => kill(c) }; };
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (from, to, dir, port, words = []) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', from, to, dir], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 30000);
  c.stderr.on('data', (d) => { all += d; });
  c.stdout.on('data', (d) => {
    all += d;
    if (!/[>\]] $/.test(all)) return;
    const question = all.slice(since), known = words.findIndex(([about]) => question.includes(about));
    since = all.length;
    c.stdin.write((known < 0 ? question.includes('Start it now') ? 'n' : '' : words.splice(known, 1)[0][1]) + '\n');
  });
  c.on('exit', () => { clearTimeout(limit); if (existsSync(at(dir, 'contract.json'))) edit(dir, (x) => { x.port = port; }); if (words.length) fail(new Error(`never asked: ${words}\n${all}`)); done(all); });
});
/** The sender in the shop has the port of the contract. */
const port = (dir) => { const r = spawnSync(exe, ['sender', dir], { cwd: work, encoding: 'utf8', input: 'y\ny\n' }); assert.equal(r.status, 0, r.stdout + r.stderr); };

async function csvToApp() {
  const latin = (text) => Buffer.from(text, 'latin1');
  mkdirSync(at('inbox'));
  writeFileSync(at('inbox/orders-1.csv'), latin('Code;Customer;City;Total;Internal note\r\nA-1;Rossi;Forlì;1.234,50;x\r\nA-2;"Bianchi; figli";Milano;12,00;y\r\nA-3;Verdi;"via Roma\r\n12";7,5;"says ""no"""\r\n'));
  const talk = await connect('inbox', 'depot', 'files', 8831, [['How often', '1s']]);
  assert.match(talk, /inbox: a semicolon between the values, WINDOWS-1252, names in the first line, numbers like 1234,50 in Total, Code tells the rows apart/, talk);
  assert.match(talk, /isn't UTF-8, so I take it for windows-1252/);
  assert.match(talk, /A-1 \| Rossi \| Forlì \| 1\.234,50/);
  const c = contract('files');
  assert.equal(c.start.url, `csv:${at('inbox')}/*.csv?separator=semicolon&encoding=windows-1252&decimal=comma&numbers=Total`);
  assert.deepEqual([c.start.key, c.start.all, c.start.by], ['Code', true, 'poll']);
  assert.equal(asks('check', 'files').code, 0, asks('check', 'files').text);
  assert.deepEqual(JSON.parse(asks('try', 'files').text), { code: 'A-1', customer: 'Rossi', city: 'Forlì', total: 1234.5 });
  said('a folder of CSV files: separator, letters, names, decimal comma and key are recognised and shown');

  const b = link('files'), have = async (codes) => { const all = (await get(`${DEPOT}/parcels`)).filter((p) => /^[AB]-/.test(p.code)); const texts = all.map((p) => JSON.stringify([p.code, p.customer, p.total])); assert.equal(new Set(texts).size, texts.length, texts.join()); return codes.every((x) => all.some((p) => p.code === x)) && all; };
  await b.start();
  const three = await until('the first file', () => have(['A-1', 'A-2', 'A-3']));
  assert.deepEqual(three.map(({ id, ...p }) => p).sort((x, y) => x.code < y.code ? -1 : 1), [{ code: 'A-1', customer: 'Rossi', city: 'Forlì', total: 1234.5 }, { code: 'A-2', customer: 'Bianchi; figli', city: 'Milano', total: 12 }, { code: 'A-3', customer: 'Verdi', city: 'via Roma\r\n12', total: 7.5 }]);

  // Written slowly, under its own name: nothing of it is taken before it's whole.
  const slow = at('inbox/orders-2.csv');
  writeFileSync(slow, 'Code;Customer;City;Total;Internal note\n');
  for (let i = 1; i <= 8; i++) { appendFileSync(slow, `B-${i};Slow ${i};`); await wait(400); assert(!(await get(`${DEPOT}/parcels`)).some((p) => p.code === `B-${i}`)); appendFileSync(slow, `Bari;${i},5;\n`); }
  await until('the slow file', () => have(Array.from({ length: 8 }, (_, i) => `B-${i + 1}`)));

  // Rows that are wrong stop, and only they.
  const wrong = 'Code;Customer;City;Total;Internal note\nB-20;Good;Bari;1;\nB-21;Short;Bari\n;No code;Bari;3;\nB-23;"Open;Bari;4;\nB-24;Good too;Bari;5;\nB-20;Again;Bari;6;\nB-26;No number;Bari;abc;\n';
  writeFileSync(at('inbox/orders-3.csv'), wrong);
  await until('the good rows', () => have(['B-20', 'B-24']));
  const stopped = await until('the wrong ones', () => { const t = asks('status', 'files').text; return /5 failed/.test(t) && t; });
  for (const w of [/orders-3\.csv, line 3: it has 3 values, and the first line names 5/, /orders-3\.csv, line 4: it has no Code/, /orders-3\.csv, line 5: a quote is opened and never closed/, /orders-3\.csv, line 7: it has the same Code as line 2/, /B-26: total: it must be a number/]) assert.match(stopped, w);
  assert.match(asks('log', 'files', '--state', 'stopped').text, /orders-3\.csv, line 5/);
  assert.match(await (await fetch(`http://127.0.0.1:8831/metrics`)).text(), /state="stopped"\} 5/);
  // Put right in the file: they go, and what was wrong is over.
  writeFileSync(at('inbox/orders-3.csv'), wrong.replace('Short;Bari\n', 'Short;Bari;2;\n').replace('\n;No code', '\nB-22;No code').replace('"Open', 'Open').replace('B-20;Again', 'B-25;Again').replace('abc', '7'));
  await until('the rows put right', () => have(['B-21', 'B-22', 'B-23', 'B-25', 'B-26']));
  await until('that nothing is stopped any more', () => /, 0 failed/.test(asks('status', 'files').text));
  said('a file is taken once it\'s whole; five wrong rows of it stop with their line, the others go, and once put right they go too');

  // The same file again, under another name and touched; a longer one; and kills all the while.
  copyFileSync(at('inbox/orders-1.csv'), at('inbox/copy.csv'));
  writeFileSync(slow, readFileSync(slow));
  const many = Array.from({ length: 300 }, (_, i) => `B-${1000 + i}`);
  writeFileSync(at('inbox/.part'), 'Code;Customer;City;Total;Internal note\n' + many.map((x, i) => `${x};Many;Bari;${i};\n`).join(''));
  renameSync(at('inbox/.part'), at('inbox/orders-4.csv'));
  for (let i = 0; i < 5; i++) { await wait(2300 + 250 * i); await b.kill(); await b.start(); }
  await until('all of them', () => have(many), 60000);
  appendFileSync(slow, 'B-9;Added;Bari;9;\n');
  await until('the added row', () => have(['B-9']));
  assert.match(logs.files, /copy\.csv has the same content as orders-1\.csv, which was read before/);
  const all = await have([]);
  assert.equal(all.length, 3 + 9 + 7 + 300);
  // A file without a column that the rules use says so, and no row of it goes.
  writeFileSync(at('inbox/orders-5.csv'), 'Code;Customer;Town;Sum\nB-90;x;y;1\n');
  await until('that a column is missing', () => /orders-5\.csv, line 1: it has no column City, Total/.test(asks('status', 'files').text));
  await b.kill();
  said(`300 rows with Bloodline killed five times: each arrives once; a copy, a touched file and one with other columns send nothing`);
}

async function appToTables(order, pg) {
  // SQLite, which another program has open and writes in too.
  const db = new DatabaseSync(at('books.db'));
  db.exec(`pragma journal_mode = wal; create table orders (id integer primary key, code text not null unique, customer text not null, city text, total real not null, paid boolean not null, "group" text default 'web', made_at text not null default current_timestamp); create table other (id integer primary key, n integer)`);
  const targets = [{ dir: 'lite', to: 'books.db', port: 8832, rows: () => db.prepare('select code, customer, city, total, paid, "group", made_at from orders order by code').all().map((r) => ({ ...r, paid: !!r.paid })) }];
  if (pg) targets.push({ dir: 'pg', to: pg.address(pg.writer, ''), port: 8833, rows: async () => (await pg.query(`select code, customer, city, total::float8 as total, paid, "group", made_at::text as made_at from ${pg.schema}.orders order by code`)).rows });
  for (const t of targets) {
    const words = [['How often', '1s']];
    t.talk = await connect('shop', t.to, t.dir, t.port, [...(t.dir === 'pg' ? [['The password of', SECRET]] : []), ['should shop send', 'order'], ...(t.dir === 'lite' ? [['become in', 'orders']] : []), ['Write them', 'y']]);
    assert.match(t.talk, /becomes a row of .*orders, found again by code: when one with the same code is there, it's written over/, t.talk);
    assert(!t.talk.includes(SECRET) && !t.talk.includes(encodeURIComponent(SECRET)), t.talk);
    const c = contract(t.dir);
    assert.equal(c.to.method, 'PUT');
    assert.equal(c.to.url, t.dir === 'pg' ? `postgres:${pg.database}/${pg.schema}/orders?code={code}` : `sqlite:${at('books.db')}/orders?code={code}`);
    assert(!JSON.stringify(c).includes(pg?.writer ?? 'nobody'));
    port(t.dir);
    t.link = link(t.dir);
    await t.link.start();
  }
  if (pg) { assert.match(targets[1].talk, /isn't encrypted/); assert.equal(statSync(at('pg/key')).mode & 0o777, 0o600); }
  let shop = node('shop');
  await until('the shop', () => get(`${SHOP}/orders`));
  // As if the database had it from before.
  db.prepare('insert into orders(code, customer, total, paid) values (?, ?, ?, ?)').run('S-0', 'Old', 1, 0);
  const evil = `Robert'); drop table orders; --"`;
  await send('POST', `${SHOP}/orders`, order(0, { customer: evil }));
  await send('POST', `${SHOP}/orders`, order(1, { city: undefined }));
  for (const t of targets) {
    const rows = await until('two rows', async () => { const r = await t.rows(); return r.length === 2 && r[0].customer === evil && r; });
    assert.deepEqual([rows[0].total, rows[0].paid, rows[1].city, rows[1].group], [0.5, true, null, 'web']);
    assert.match(rows[0].made_at, /^20\d\d-/);
  }
  assert.equal(db.prepare('select count(*) as n from orders').get().n, 2);
  // Many, with changes, while Bloodline and the shop are killed and another program holds the database.
  const want = new Map();
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < 8; i++) { const n = 10 + round * 8 + i; await send('POST', `${SHOP}/orders`, order(n)); want.set(`S-${n}`, `Buyer ${n}`); }
    for (let i = 0; i < 4; i++) { const n = 10 + round * 8 + i; await send('PATCH', `${SHOP}/orders/${n}`, { customer: `Changed ${n}` }); want.set(`S-${n}`, `Changed ${n}`); }
    if (round === 1) { db.exec('begin immediate; insert into other(n) values (1)'); await wait(700); db.exec('commit'); }
    await wait(80 * round);
    for (const t of targets) { await t.link.kill(); await t.link.start(); }
    if (round % 2) { await kill(shop); shop = node('shop'); await until('the shop', () => get(`${SHOP}/orders`)); }
  }
  for (const t of targets) {
    await until(`all rows in ${t.dir}`, async () => { const r = await t.rows(); return r.length === want.size + 2 && r.every((x) => !want.has(x.code) || want.get(x.code) === x.customer); }, 60000);
    assert.equal((await status(t.dir)).counts.failed, 0);
  }
  assert.equal(db.prepare('pragma integrity_check').get().integrity_check, 'ok');
  // What the table doesn't allow stops that record, with the reason.
  if (pg) {
    await pg.query(`alter table ${pg.schema}.orders add constraint cheap check (total < 1000)`);
    await send('POST', `${SHOP}/orders`, order(900, { total: 5000 }));
    await until('that it stops', () => /violates check constraint/.test(asks('status', 'pg').text));
    assert(!/Buyer 900/.test(asks('status', 'pg').text));
    // With another password it waits, and goes on with the right one.
    const key = read('pg/key');
    writeFileSync(at('pg/key'), key.replace(/:[^:@]*@/, ':wrong@'));
    await send('POST', `${SHOP}/orders`, order(901));
    await until('that the password is wrong', () => /doesn't take the name and the password/.test(asks('status', 'pg').text));
    writeFileSync(at('pg/key'), key);
    asks('retry', 'pg');
    await until('the one that waited', async () => (await targets[1].rows()).some((r) => r.code === 'S-901'));
  }
  for (const t of targets) await t.link.kill();
  db.close();
  await kill(shop);
  said(`${want.size} orders with ${want.size / 2} changes into SQLite${pg ? ' and PostgreSQL' : ''}, with everything killed in turn: one row each, as it is now, and nothing of what a value says is SQL`);
}

/** Rows of a table that become parcels. `t` runs statements in it. */
async function tableToApp(t) {
  await t.run(`create table sales (id ${t.serial} primary key, code text not null unique, customer text not null, city text, total numeric(10,2) not null, secret_note text, updated_at ${t.moment} not null)`);
  await t.run(`insert into sales(code, customer, total, secret_note, updated_at) values ('${t.mark}-old', 'Old', 1, 'hush-hush', ${t.when(-86400)})`);
  const talk = await connect(t.from, 'depot', t.dir, t.port, [...t.words, ...(t.many ? [['should', 'sales']] : []), ['How often', '1s']]);
  assert.match(talk, /never writes in it\. (id|code) tells one row from the others, and updated_at says what is new or changed/, talk);
  assert.deepEqual([contract(t.dir).start.since, contract(t.dir).start.pages, contract(t.dir).start.all], ['after=updated_at', 'cursor cursor', false]);
  assert.equal(asks('check', t.dir).code, 0, asks('check', t.dir).text);
  assert.equal(JSON.parse(asks('try', t.dir).text).code, `${t.mark}-old`);
  const b = link(t.dir), mine = async () => (await get(`${DEPOT}/parcels`)).filter((p) => p.code.startsWith(`${t.mark}-`)), have = async (want) => { const all = await mine(); const texts = all.map((p) => `${p.code} ${p.customer}`); assert.equal(new Set(texts).size, texts.length); return want.every((w) => texts.includes(w)); };
  const insert = (n, when, customer = `Buyer ${n}`) => `insert into sales(code, customer, city, total, secret_note, updated_at) values ('${t.mark}-${n}', '${customer}', 'Bari', ${n}.25, 'hush-hush', ${when})`;
  await b.start();
  await until('the first look', () => /1 records were at/.test(logs[t.dir]));
  // Far more rows with the very same time than a page has.
  await t.run('begin'); for (let i = 0; i < 1200; i++) await t.run(insert(i, t.when(0))); await t.run('commit');
  await wait(1500); await b.kill(); await b.start();
  await until('1200 rows of one moment', () => have(Array.from({ length: 1200 }, (_, i) => `${t.mark}-${i} Buyer ${i}`)), 90000);
  // One whose transaction began before those that are there already, and ends after they were read.
  if (t.late) {
    await t.late.run('begin');
    await t.late.run(insert(2000, 'now()'));
    await wait(300);
    await t.run(insert(2001, 'now()'));
    await until('the later one', () => have([`${t.mark}-2001 Buyer 2001`]));
    await wait(1500);
    await t.late.run('commit');
    await until('the one that was late', () => have([`${t.mark}-2000 Buyer 2000`]));
  }
  await t.run(`update sales set customer = 'Moved', updated_at = ${t.when(1)} where code = '${t.mark}-7'`);
  await until('the change', () => have([`${t.mark}-7 Moved`]));
  const p = (await mine()).filter((x) => x.code === `${t.mark}-7`);
  assert.deepEqual([p.length, p[0].id, p[1].total], [2, p[1].id, 7.25]);
  await wait(1500);
  assert.equal((await mine()).length, 1201 + (t.late ? 2 : 0));
  // One that comes with a time long gone, behind far more rows than a look goes back: the first look of the next day finds it.
  await t.run(insert(3000, t.when(-3600)));
  await wait(2500);
  assert(!(await mine()).some((x) => x.code === `${t.mark}-3000`));
  await b.kill();
  const queue = new DatabaseSync(at(t.dir, 'events.db'));
  queue.exec('update start set begun = begun - 86400000');
  queue.close();
  await b.start();
  await until('the one that nobody saw', () => have([`${t.mark}-3000 Buyer 3000`]));
  await wait(1500);
  assert.equal((await mine()).length, 1202 + (t.late ? 2 : 0));
  assert(!(await mine()).some((x) => x.customer === 'Old'));
  await b.kill();
  assert(!readFileSync(at(t.dir, 'events.db')).includes('hush-hush') && !logs[t.dir].includes('hush'));
  said(`${t.name}: 1200 rows with the same time over three pages, ${t.late ? 'one that was committed late, ' : ''}a change, and a kill: each goes once, the old one stays out, and one with a time long gone is found the day after`);
}

/** A mail server that keeps what it takes, and does as it's told. */
const mailbox = { mails: [], tries: [], later: 0, refuse: '', heard: '' };
const smtp = (socket) => {
  let text = '', data = null, to = [], who = false;
  const say = (s) => socket.write(s + '\r\n');
  socket.on('error', () => {});
  socket.on('data', (d) => {
    text += d;
    for (let end; (end = text.indexOf('\r\n')) >= 0; ) {
      const line = text.slice(0, end);
      text = text.slice(end + 2);
      if (data) {
        if (line !== '.') { data.push(line); continue; }
        const mail = { to, text: data.join('\n') };
        mailbox.tries.push(mail);
        data = null;
        if (mailbox.later-- > 0) { say('451 try again later'); continue; }
        mailbox.mails.push(mail);
        say('250 taken');
        continue;
      }
      mailbox.heard += line + '\n';
      const word = line.split(' ')[0].toUpperCase();
      if (word === 'EHLO') { to = []; socket.write('250-box.test\r\n250-SIZE 1000000\r\n250 AUTH PLAIN LOGIN\r\n'); }
      else if (word === 'AUTH') { who = Buffer.from(line.split(' ')[2] ?? '', 'base64').toString() === `\0orders@shop.test\0${SECRET}`; say(who ? '235 welcome' : '535 5.7.8 wrong password for orders@shop.test'); }
      else if (word === 'MAIL') say(who ? '250 ok' : '530 sign in first');
      else if (word === 'RCPT') { const a = /<(.*)>/.exec(line)[1]; if (a === mailbox.refuse) say('550 no such person'); else { to.push(a); say('250 ok'); } }
      else if (word === 'DATA') { data = []; say('354 go on'); }
      else if (word === 'QUIT') { say('221 bye'); socket.end(); }
      else say('500 what?');
    }
  });
  say('220 box.test');
};

async function appToMail(order) {
  const box = createServer(smtp).listen(8023, '127.0.0.1');
  const locked = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('own.key'), '-out', at('own.pem'), '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { encoding: 'utf8' });
  assert.equal(locked.status, 0, locked.stderr);
  const safe = createTlsServer({ key: readFileSync(at('own.key')), cert: readFileSync(at('own.pem')) }, smtp).listen(8024, '127.0.0.1');
  safe.on('tlsClientError', () => {});
  try {
    const wrong = await connect('shop', 'smtp://orders%40shop.test@127.0.0.1:8023', 'mail', 8834, [['The password of', 'a guess']]);
    assert.match(wrong, /doesn't take the name and the password: 535/, wrong);
    assert(!wrong.includes('a guess') && !existsSync(at('mail/key')));
    mailbox.heard = '';
    const strange = await connect('shop', 'smtps://orders%40shop.test@localhost:8024', 'mail', 8834, [['The password of', SECRET]]);
    assert.match(strange, /its certificate isn't one that I trust/, strange);
    assert(!/AUTH/.test(mailbox.heard));
    const talk = await connect('shop', 'smtp://orders%40shop.test@127.0.0.1:8023', 'mail', 8834, [['The password of', SECRET], ['should shop send', 'order'], ['to  text', 'email'], ['subject  text', 'code'], ['text  text', 'customer + city'], ['Write them', 'y']]);
    assert.match(talk, /isn't encrypted\. That's only accepted since it's on this computer/, talk);
    assert.equal(contract('mail').to.url, 'mail:server?from=orders%40shop.test');
    assert(!read('mail/contract.json').includes('8023') && !read('mail/contract.json').includes(SECRET));
    port('mail');
    const b = link('mail');
    await b.start();
    const shop = node('shop');
    await until('the shop', () => get(`${SHOP}/orders`));
    await send('POST', `${SHOP}/orders`, order(3001, { code: 'Città\r\nBcc: thief@evil.test\r\n\r\nand a new body', email: 'anna@home.test, bob@home.test', city: '.\r\n.\r\nQUIT' }));
    const first = await until('the message', () => mailbox.mails[0]);
    const [head, body] = first.text.split('\n\n');
    assert.deepEqual(first.to, ['anna@home.test', 'bob@home.test']);
    assert(!/^bcc/im.test(head) && first.text.split('\n\n').length === 2, first.text);
    const subject = [...head.matchAll(/=\?utf-8\?B\?(.*?)\?=/g)].map((m) => Buffer.from(m[1], 'base64').toString()).join('');
    assert.equal(subject, 'Città Bcc: thief@evil.test and a new body');
    assert.equal(Buffer.from(body, 'base64').toString(), 'Buyer 3001 .\r\n.\r\nQUIT');
    assert.match(head, /^From: orders@shop\.test$/m); assert.match(head, /^To: anna@home\.test,\n bob@home\.test$/m); assert.match(head, /^Message-ID: <[0-9a-f]{40}@shop\.test>$/m); assert.match(head, /^Date: \w{3}, \d\d \w{3} 20\d\d /m);
    // An address that would say more than an address stops the record.
    await send('POST', `${SHOP}/orders`, order(3002, { email: 'a@home.test>\r\nRCPT TO:<thief@evil.test' }));
    await until('that it stops', () => /is no mail address/.test(asks('status', 'mail').text));
    assert(!mailbox.heard.includes('thief@evil.test'));
    // The server says later: the same message goes again, with the same Message-ID, and a kill in between changes nothing.
    mailbox.later = 3;
    await send('POST', `${SHOP}/orders`, order(3003));
    await until('a try', () => mailbox.later < 3);
    await b.kill(); await b.start();
    await until('the second message', () => mailbox.mails.length === 2);
    const ids = mailbox.tries.slice(1).map((m) => /^Message-ID: (.*)$/m.exec(m.text)[1]);
    assert(ids.length === 4 && new Set(ids).size === 1, ids.join());
    mailbox.refuse = 'nobody@home.test';
    await send('POST', `${SHOP}/orders`, order(3004, { email: 'anna@home.test, nobody@home.test' }));
    await until('that nobody is refused', () => /doesn't take messages to nobody@home\.test: 550 no such person/.test(asks('status', 'mail').text));
    for (let i = 0; i < 12; i++) await send('POST', `${SHOP}/orders`, order(3100 + i));
    await wait(200); await b.kill(); await b.start();
    await until('the rest', () => mailbox.mails.length >= 14);
    await wait(500);
    const each = mailbox.mails.map((m) => /^Message-ID: (.*)$/m.exec(m.text)[1]);
    assert.equal(new Set(each).size, 14);
    await b.kill(); await kill(shop);
    said(`14 orders by mail (${each.length - 14} twice, by the same Message-ID): nothing in a value becomes a header, a wrong password and an unknown certificate are found out at once`);
  } finally { box.close(); safe.close(); }
}

/** On a private network somebody in between may say in a server's name that there's no encryption: then nothing goes out. */
async function privateNetwork(order) {
  const host = Object.values(networkInterfaces()).flat().map((i) => i.address).find((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a));
  if (!host) return said('(not tried: servers on a private network, since this computer is on none)');
  let asked = Buffer.alloc(0);
  const box = createServer(smtp).listen(8023, host), base = createServer((s) => { s.on('error', () => {}); s.on('data', (d) => { asked = Buffer.concat([asked, d]); s.write('N'); }); }).listen(8025, host);
  try {
    mailbox.heard = '';
    const no = await connect('shop', `smtp://orders%40shop.test@${host}:8023`, 'near', 8834, [['The password of', SECRET]]);
    assert.match(no, /doesn't offer to encrypt the connection, so nothing is sent over it.*\?sslmode=disable at the end of the address/, no);
    assert.equal(mailbox.heard, 'EHLO bloodline\nSTARTTLS\n');
    const nor = await connect('shop', `postgres://orders@${host}:8025/shop`, 'nearpg', 8833, [['The password of', SECRET]]);
    assert.match(nor, /can't be encrypted safely: the server doesn't offer it.*\?sslmode=disable/, nor);
    // Only the 8 bytes that ask for encryption.
    assert.equal(asked.toString('hex'), '0000000804d2162f');
    const talk = await connect('shop', `smtp://orders%40shop.test@${host}:8023?sslmode=disable`, 'near', 8834, [['The password of', SECRET], ['should shop send', 'order'], ['to  text', 'email'], ['subject  text', 'code'], ['text  text', 'customer'], ['Write them', 'y']]);
    assert.match(talk, /isn't encrypted\. That's only accepted since/, talk);
    port('near');
    // From here on as if the server had offered encryption when it was connected, and doesn't any more.
    writeFileSync(at('near/key'), read('near/key').replace('?sslmode=disable', ''));
    mailbox.heard = ''; mailbox.later = 0; mailbox.refuse = '';
    const before = mailbox.tries.length, b = link('near'), shop = node('shop');
    await b.start();
    await until('the shop', () => get(`${SHOP}/orders`));
    await send('POST', `${SHOP}/orders`, order(8001));
    await until('that it waits', () => /nothing was sent: the connection can't be encrypted safely/.test(asks('log', 'near').text));
    await until('a second try', () => mailbox.heard.split('STARTTLS').length > 2);
    assert.match(mailbox.heard, /^(EHLO bloodline\nSTARTTLS\n)+$/);
    assert.match(asks('status', 'near').text, /1 pending.*\n8001 waits: .*so nothing is sent over it\. .*\?sslmode=disable at the end of the address/);
    assert.equal(mailbox.tries.length, before);
    assert.equal((await status('near')).counts.failed, 0);
    writeFileSync(at('near/key'), read('near/key').trim() + '?sslmode=disable\n');
    await until('the message, once the address says so', () => mailbox.tries.length === before + 1);
    await b.kill();
    // The same with a database: a table connected before, and a server that now says it has no encryption.
    edit('near', (x) => { x.to = { ...x.to, app: 'postgres:shop', url: 'postgres:shop/public/orders?code={code}', method: 'PUT' }; x.fields = x.fields.filter((f) => f.to === 'subject').map((f) => ({ ...f, to: 'code' })); });
    writeFileSync(at('near/key'), `postgres://orders:${encodeURIComponent(SECRET)}@${host}:8025/shop\n`);
    asked = Buffer.alloc(0);
    await b.start();
    await send('POST', `${SHOP}/orders`, order(8002));
    await until('that the database waits', () => /8002 waits: .*can't be encrypted safely: the server doesn't offer it/.test(asks('status', 'near').text));
    await until('a second try', () => asked.length > 8);
    assert.match(asks('log', 'near').text, /8002 .*nothing was sent: the connection can't be encrypted safely/);
    assert.match(asked.toString('hex'), /^(0000000804d2162f)+$/);
    assert.equal((await status('near')).counts.failed, 0);
    await b.kill(); await kill(shop);
    said('on a private network a server that offers no encryption gets neither the name nor a message, unless the address says that it may, and PostgreSQL no more than the question; `status` and the log say why it waits');
  } finally { box.close(); base.close(); }
}

async function appToFile(order) {
  write('export/orders.csv', 'Code;Customer;City;Total\r\n');
  const talk = await connect('shop', 'export/orders.csv', 'lines', 8835, [['Is that right', 'decimal comma'], ['should shop send', 'order'], ['Write them', 'y']]);
  assert.match(talk, /numbers like 1234,50/, talk);
  assert.match(talk, /Each Order becomes a line at the end of orders/, talk);
  port('lines');
  const b = link('lines');
  await b.start();
  const shop = node('shop');
  await until('the shop', () => get(`${SHOP}/orders`));
  await send('POST', `${SHOP}/orders`, order(5000, { customer: 'Rossi; "figli"\r\ndi Anna' }));
  await until('the line', () => read('export/orders.csv').includes('S-5000'));
  assert.equal(read('export/orders.csv'), 'Code;Customer;City;Total\r\nS-5000;"Rossi; ""figli""\r\ndi Anna";Bari;5000,5\r\n');
  const n = 160;
  for (let i = 1; i <= n; i++) { await send('POST', `${SHOP}/orders`, order(5000 + i)); if (i % 20 === 0) { await wait(30 + i); await b.kill(); await b.start(); } }
  const lines = await until('all lines', () => { const l = read('export/orders.csv').split('\r\n').slice(3, -1); return l.length >= n && l; }, 60000);
  await wait(500);
  assert.equal(read('export/orders.csv').split('\r\n').length, n + 4);
  assert.equal(new Set(lines).size, n);
  for (const l of lines) assert.match(l, /^S-(\d+);Buyer \1;Bari;\1,5$/);
  // As if it had died in the middle of a line: half of it goes, and it's there whole.
  await b.kill();
  const db = new DatabaseSync(at('lines/events.db')), size = statSync(at('export/orders.csv')).size, whole = `S-${5000 + n};Buyer ${5000 + n};Bari;${5000 + n},5\r\n`;
  assert(read('export/orders.csv').includes(whole));
  const key = db.prepare('select key, at from data_lines order by at desc limit 1').get(), last = read('export/orders.csv').slice(Buffer.from('').length).split('\r\n').at(-2) + '\r\n';
  db.prepare("update data_lines set done = 0, text = ? where key = ?").run(Buffer.from(last).toString('base64'), key.key);
  const id = /^S-(\d+)/.exec(last)[1];
  db.prepare("update events set state = 'pending', tries = 0, due = 0 where key = ?").run(id);
  db.close();
  writeFileSync(at('export/orders.csv'), readFileSync(at('export/orders.csv')).subarray(0, size - 7));
  await b.start();
  await until('the broken line whole again', () => statSync(at('export/orders.csv')).size === size && read('export/orders.csv').endsWith(last));
  // Taken away and wanted new for each day.
  renameSync(at('export/orders.csv'), at('export/taken.csv'));
  edit('lines', (c) => { c.to.url += '&new=day'; });
  await wait(700);
  await send('POST', `${SHOP}/orders`, order(5900));
  const daily = `export/orders-${new Date().toISOString().slice(0, 10)}.csv`;
  await until('the file of today', () => existsSync(at(daily)) && read(daily) === 'Code;Customer;City;Total\nS-5900;Buyer 5900;Bari;5900,5\n');
  await b.kill(); await kill(shop);
  said(`${n + 1} lines at the end of a CSV file with eight kills: each once and whole; half a line is put right, and a new file begins with its names`);
}

/** An app, and then a table that keeps the number that the app gave. */
async function onwards(order) {
  const db = new DatabaseSync(at('ledger.db')), depot = node('depot');
  db.exec('create table entries (id integer primary key, order_code text not null unique, parcel_id text not null, total real not null)');
  const talk = await connect('shop', 'depot', 'chain', 8839, [['should shop send', 'order'], ['go on to another app', 'ledger.db'], ['parcel_id  text', '@to.id'], ['Write them', 'y']]);
  const c = contract('chain'), link2 = c.then[0];
  assert.deepEqual([link2.to.method, link2.to.url, link2.fields.find((f) => f.to === 'parcel_id').from], ['PUT', `sqlite:${at('ledger.db')}/entries?order_code={order_code}`, ['@to.id']], talk);
  port('chain');
  const b = link('chain');
  await b.start();
  const shop = node('shop');
  await until('both apps', async () => (await get(`${SHOP}/orders`)) && get(`${DEPOT}/parcels`));
  for (let i = 0; i < 20; i++) { await send('POST', `${SHOP}/orders`, order(7000 + i)); if (i % 7 === 3) { await b.kill(); await b.start(); } }
  const rows = await until('20 entries', () => { const r = db.prepare('select order_code, parcel_id, total from entries order by order_code').all(); return r.length === 20 && r; });
  const parcels = await get(`${DEPOT}/parcels`);
  assert.equal(parcels.length, 20);
  for (const r of rows) assert.equal(parcels.find((p) => p.id === r.parcel_id).code, r.order_code);
  assert.equal(asks('check', 'chain').code, 0, asks('check', 'chain').text);
  await b.kill(); await kill(shop); await kill(depot); db.close();
  rmSync(at('depot/state.json'));
  said('20 orders to an app and from there into a table, with the number that the app gave each, and kills in between');
}

/** From one file of JSON lines to another: no app at all. */
async function linesToLines() {
  write('in.jsonl', '{"code":"J-1","customer":{"name":"Anna"},"total":1.5,"paid":true}\n');
  write('out.jsonl', '{"code":"","name":"","total":0}\n');
  const talk = await connect('in.jsonl', 'out.jsonl', 'json', 8838, [['How often', '1s']]);
  const c = contract('json');
  assert(c.start?.key === 'code' && c.to.url === `lines:${at('out.jsonl')}`, talk);
  const b = link('json');
  await b.start();
  appendFileSync(at('in.jsonl'), 'not JSON\n' + Array.from({ length: 30 }, (_, i) => JSON.stringify({ code: `J-${i + 2}`, customer: { name: `Zoë ${i}` }, total: i, paid: false }) + '\n').join(''));
  await wait(2600); await b.kill(); await b.start();
  const lines = await until('31 lines', () => { const l = read('out.jsonl').trim().split('\n').slice(1).map((x) => JSON.parse(x)); return l.length === 31 && l; });
  assert.deepEqual(lines.find((l) => l.code === 'J-2'), { code: 'J-2', name: 'Zoë 0', total: 0 });
  assert.equal(new Set(lines.map((l) => l.code)).size, 31);
  assert.match(asks('status', 'json').text, /in\.jsonl, line 2: it isn't JSON/);
  await b.kill();
  said('31 JSON lines from one file into another with a kill in between, and the one that is no JSON stops with its line');
}

/** The database that POSTGRES_URL names, with a schema and two roles for this. */
async function postgres() {
  const url = process.env.POSTGRES_URL;
  if (!url) return null;
  mkdirSync(at('client'));
  writeFileSync(at('client/package.json'), '{ "name": "client", "private": true }');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund', 'pg@8'], { cwd: at('client'), stdio: 'pipe' });
  const { Client } = createRequire(at('client/x.js'))('pg');
  const tag = `bloodline_${randomBytes(4).toString('hex')}`, open = async () => { const c = new Client({ connectionString: url }); await c.connect(); await c.query(`set search_path = ${tag}`); return c; };
  const main = await open(), late = await open(), u = new URL(url), p = { schema: tag, writer: `${tag}_w`, reader: `${tag}_r`, database: decodeURIComponent(u.pathname.slice(1)), query: (...a) => main.query(...a), late: { run: (s) => late.query(s) } };
  p.address = (role, password) => `postgres://${role}${password ? `:${encodeURIComponent(password)}` : ''}@${u.host}/${encodeURIComponent(p.database)}`;
  await main.query(`create schema ${tag}`);
  for (const r of [p.writer, p.reader]) await main.query(`create role ${r} login password '${SECRET}'; grant usage on schema ${tag} to ${r}`);
  await main.query(`create table orders (id bigint generated always as identity primary key, code text not null unique, customer text not null, city text, total numeric(12,2) not null, paid boolean not null, "group" text default 'web', made_at timestamptz not null default now()); grant select, insert, update on orders to ${p.writer}`);
  p.end = async () => {
    try { await late.query('rollback'); await main.query('rollback'); await main.query(`drop schema ${tag} cascade; drop role ${p.writer}; drop role ${p.reader}`); } finally { await main.end(); await late.end(); }
  };
  return p;
}

let pg;
try {
  for (const [name, text] of Object.entries(FILES)) write(name, text);
  pg = await postgres();
  const order = (n, more = {}) => ({ id: String(n), code: `S-${n}`, customer: `Buyer ${n}`, email: `buyer${n}@home.test`, city: 'Bari', total: n + 0.5, paid: true, ...more });
  const chosen = process.argv.slice(2), part = async (name, does) => { if (!chosen.length || chosen.includes(name)) await does(); };
  // Reading the shop for the ones after must not find the lines of the ones before.
  const fresh = () => { rmSync(at('shop'), { recursive: true, force: true }); for (const [name, text] of Object.entries(FILES)) if (name.startsWith('shop/')) write(name, text); };
  await part('tables', () => appToTables(order, pg));
  fresh();
  await part('lines', () => appToFile(order));
  await part('lines', linesToLines);
  fresh();
  await part('mail', () => appToMail(order));
  fresh();
  await part('mail', () => privateNetwork(order));
  fresh();
  await part('chain', () => onwards(order));
  const depot = node('depot');
  await until('the depot', () => get(`${DEPOT}/parcels`));
  await part('files', csvToApp);
  await part('rows', async () => {
    const db = new DatabaseSync(at('till.db'));
    await tableToApp({ name: 'SQLite', dir: 'till', from: 'till.db', port: 8836, mark: 'T', words: [], serial: 'integer', moment: 'text', run: async (s) => db.exec(s), when: (s) => `'${new Date(Math.floor(Date.now() / 1000) * 1000 + s * 1000).toISOString()}'` });
    db.close();
    if (pg) await tableToApp({ name: 'PostgreSQL', dir: 'pgtill', from: pg.address(pg.reader, SECRET), port: 8837, mark: 'P', words: [], many: true, serial: 'bigserial', moment: 'timestamptz', late: pg.late, run: async (s) => { await pg.query(s); if (s.startsWith('create')) await pg.query(`grant select on sales to ${pg.reader}`); }, when: (s) => `date_trunc('second', now()) + interval '${s} seconds'` });
  });
  await kill(depot);
  // Nothing secret anywhere but in the files that hold it.
  for (const dir of ['files', 'lite', 'lines', 'json', 'mail', 'near', 'chain', 'till', 'pg', 'pgtill'].filter((d) => existsSync(at(d)))) for (const f of readdirSync(at(dir), { recursive: true })) {
    if (/(^|[\\/])key$/.test(f) || !statSync(at(dir, f)).isFile()) continue;
    const t = readFileSync(at(dir, f));
    for (const s of [SECRET, encodeURIComponent(SECRET)]) assert(!t.includes(s), `${dir}/${f}`);
  }
  if (pg) for (const who of [pg.writer, pg.reader]) assert(!Object.values(logs).join('').includes(who), who);
  assert(!Object.values(logs).join('').includes(SECRET) && !Object.values(logs).join('').includes(encodeURIComponent(SECRET)));
  said(`no password in a contract, a queue or the log${pg ? '' : ' (PostgreSQL not tried: POSTGRES_URL is missing)'}`);
} finally {
  await Promise.all([...running].map(kill));
  await pg?.end();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
