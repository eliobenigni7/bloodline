// node demo/test-logic.mjs : connects a shop to a depot so that every line of a paid order becomes a pick of its own, with the customer
// looked up at the depot first. It tests that other orders stay out, that lookups that fail are tried again, that a process killed halfway
// through an order sends only what isn't confirmed, and what follows a change. It needs FastAPI as the other demos do, uses port 8005 and
// one from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILES = {
  'shop/order.ts': `export interface OrderLine {
  id: string;
  sku: string;
  qty: number;
  grossPrice: number;
}

export interface Order {
  id: string;
  email: string;
  currency: string;
  status: 'open' | 'paid' | 'cancelled';
  secretNote: string;
  lines: OrderLine[];
}
`,
  'shop/orders.ts': `import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Order } from './order.ts';

const FILE = 'orders.json';
const all = (): Order[] => JSON.parse(readFileSync(FILE, 'utf8'));
const ordersRepository = {
  async findById(id: string): Promise<Order> { return all().find((o) => o.id === id)!; },
  async save(order: Order): Promise<Order> { writeFileSync(FILE, JSON.stringify([...all().filter((o) => o.id !== order.id), order])); return order; },
};

export async function createOrder(dto: Order): Promise<Order> {
  const order = await ordersRepository.save(dto);
  return order;
}

export async function changeOrder(id: string, change: Partial<Order>): Promise<Order> {
  const order = await ordersRepository.findById(id);
  const changed = await ordersRepository.save({ ...order, ...change });
  return changed;
}

const does: Record<string, (...a: any[]) => Promise<unknown>> = { createOrder, changeOrder };
for await (const line of createInterface({ input: process.stdin })) {
  const [what, ...args] = JSON.parse(line);
  await does[what](...args);
  console.log('done');
}
`,
  'depot/main.py': `import asyncio
import json
import os
from typing import Optional

import uvicorn
from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel

app = FastAPI()
STATE = "state.json"


class PickIn(BaseModel):
    customer_id: str
    order_ref: str
    sku: str
    quantity: int
    net_price: Optional[float] = None
    rate: Optional[float] = None


class PickPatch(BaseModel):
    quantity: Optional[int] = None


class Pick(BaseModel):
    id: str
    sku: str


def state() -> dict:
    if os.path.exists(STATE):
        return json.load(open(STATE))
    return {"picks": {}, "asked": [], "looked": [], "customers": {}, "closed": False, "slow": 0}


def keep(s: dict) -> None:
    with open(STATE + ".new", "w") as out:
        json.dump(s, out)
    os.replace(STATE + ".new", STATE)


@app.middleware("http")
async def seen(request: Request, call_next):
    # Outside the guard against repeats: every request that arrives.
    if request.method in ("POST", "PATCH") and request.url.path != "/test":
        s = state()
        s["asked"].append([request.method, request.headers.get("idempotency-key", "")])
        keep(s)
    return await call_next(request)


@app.get("/v1/customers")
async def customers(email: str, x_api_key: str = Header("")) -> dict:
    if x_api_key != "k-1":
        raise HTTPException(401, "who are you?")
    s = state()
    s["looked"].append(email)
    keep(s)
    if s["closed"]:
        raise HTTPException(503, "the customers are being moved")
    return {"data": [{"id": s["customers"][email]}] if email in s["customers"] else []}


@app.post("/v1/picks", status_code=201)
async def add_pick(pick: PickIn, x_api_key: str = Header("")) -> Pick:
    if x_api_key != "k-1":
        raise HTTPException(401, "who are you?")
    await asyncio.sleep(state()["slow"])
    if pick.sku == "BROKEN":
        raise HTTPException(422, "nobody makes that any more")
    s = state()
    name = f"P{len(s['picks']) + 1}"
    s["picks"][name] = pick.model_dump()
    keep(s)
    return Pick(id=name, sku=pick.sku)


@app.patch("/v1/picks/{pick_id}")
async def change_pick(pick_id: str, change: PickPatch) -> dict:
    s = state()
    s["picks"][pick_id].update(change.model_dump(exclude_unset=True))
    keep(s)
    return {"ok": True}


@app.post("/test")
async def test(request: Request) -> dict:
    # Waited for first: a pick that is kept in between would be written over.
    change = await request.json()
    s = {**state(), **change}
    keep(s)
    return s


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8005)
`,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-logic-'));
const DEPOT = 'http://127.0.0.1:8005', running = new Set();
let log = '';
const run = (cmd, args, cwd, stdio = ['ignore', 'ignore', 'pipe']) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio }); c.stderr.on('data', (d) => { if (cmd !== 'python') log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log}\n${JSON.stringify(await state().catch(() => ''))}`); await new Promise((r) => setTimeout(r, 30)); } };
const state = async (now = {}) => (await fetch(DEPOT + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(now) })).json();
const contract = () => JSON.parse(readFileSync(join(work, 'link/contract.json'), 'utf8'));
const counts = async () => ({ left: 0, ...(await (await fetch(`http://127.0.0.1:${contract().port}/status`)).json()).counts });
const settled = (sent, left, failed = 0) => until(`${sent} sent, ${left} left out, ${failed} failed`, async () => { const c = await counts(); return c.pending === 0 && c.sent === sent && c.left === left && c.failed === failed; });
const says = (...args) => new Promise((done) => { const c = spawn(exe, args, { cwd: work }); let all = ''; for (const o of [c.stdout, c.stderr]) o.on('data', (d) => { all += d; }); c.on('close', () => done(all)); });
const said = (s) => console.log('ok  ' + s);
const depot = async () => { const d = run('python', ['-B', 'main.py'], 'depot'); await until('the depot', () => state()); return d; };
const bloodline = async () => { const b = run(exe, ['run', 'link'], '.'); await until('bloodline', counts); return b; };
const line = (id, sku = `sku-${id}`, qty = 1) => ({ id, sku, qty, grossPrice: 12.2 });
const order = (id, status, lines, email = 'ada@example.com') => ({ id, email, currency: 'EUR', status, secretNote: 'hush', lines });
const picks = async (id) => Object.values((await state()).picks).filter((p) => p.order_ref === id.padStart(6, '0'));
let shop, lines;
const does = async (...what) => { shop.stdin.write(JSON.stringify(what) + '\n'); assert.equal((await lines.next()).value, 'done', log); };
/** Answers the questions of `connect` by what they ask, each answer once, and gives back all that it said. It goes away at the question `end`. */
const connect = (words, dir = 'link', args = [], env = {}, end = '') => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'shop', 'depot', dir, ...args], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '', ...env } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  c.stdout.on('data', (d) => {
    all += d;
    if (!/[>\]] $/.test(all)) return;
    const question = all.slice(since), known = words.findIndex(([about]) => question.includes(about));
    since = all.length;
    if (end && question.includes(end)) return void c.stdin.end();
    c.stdin.write((known < 0 ? '' : words.splice(known, 1)[0][1]) + '\n');
  });
  c.on('exit', () => { clearTimeout(limit); done(all); });
});

// Another server, which has the rates and must not be told the depot's key.
const heard = [];
let listed = [], looks = 0, slowly = 0;
const rates = createServer((q, r) => { if (q.url === '/orders') { looks++; return void setTimeout(() => r.setHeader('content-type', 'application/json').end(JSON.stringify(listed)), slowly); } heard.push([q.url, q.headers['x-api-key'] ?? '']); if (q.url === '/rate/EUR') r.end('{"rate": 1.5}'); else { r.statusCode = 404; r.end('no'); } });

try {
  await new Promise((r) => rates.listen(0, '127.0.0.1', r));
  const RATES = `http://127.0.0.1:${rates.address().port}`;
  for (const [name, text] of Object.entries(FILES)) { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); }
  writeFileSync(join(work, 'shop/orders.json'), '[]');
  const page = 'the number of a line to change';
  const talk = await connect([['should shop send', 'order'], ['become in depot', 'pick'], ['Should every item become', ''], ['customer_id  text', 'email'], ['order_ref  text', 'id | pad 6 0'],
    ['sku  text', 'lines[].sku'], ['quantity  number', 'lines[].qty'],
    [page, 'only status is payed'], [page, 'only status is Paid'], [page, `lookup customer ${DEPOT}/v1/customers?email={email} data[]`], [page, `lookup rate ${RATES}/rate/{currency} rate empty`],
    [page, '1'], ['customer_id  text', '@customer.id'], [page, '5'], ['net_price  number', 'grossPrice | divide_by 1.22 2'], [page, '6'], ['rate  number', '@rate'],
    ['Does it want a key', 'X-Api-Key'], ['Start it now', 'n']]);
  assert.match(talk, /PickIn is about one thing at a time, and Order has a list of them in lines\[\]/, talk);
  assert.match(talk, /status is never payed: it's one of open, paid, cancelled/, talk);
  writeFileSync(join(work, 'link/key'), 'k-1\n');
  const c = contract();
  assert.deepEqual(c.only, [{ value: 'status', is: 'is', arg: 'paid', status: 'ok' }], talk);
  assert.deepEqual([c.each, c.each_key], ['lines[]', 'lines[].id'], talk);
  assert.deepEqual(c.lookup.map((l) => [l.name, l.take, l.missing]), [['customer', 'data[]', 'stop'], ['rate', 'rate', 'empty']], talk);
  assert.equal(c.to.change?.url, DEPOT + '/v1/picks/{@id}', talk);
  const used = readFileSync(join(work, 'shop/send-to-bloodline.ts'), 'utf8').match(/const used = (.*);/)[1];
  assert.deepEqual(JSON.parse(used), { id: true, lines: [{ sku: true, qty: true, grossPrice: true, id: true }], status: true, email: true, currency: true });
  said('connect proposes a record for every line; a condition, two lookups and steps are added on the page of the rules, and a status that there isn\'t is refused');

  // In the person's words, by way of an AI: a stand-in, which costs nothing. Not on Windows, where a script can't stand in for a program.
  if (process.platform !== 'win32') {
    const type = (name, file, n, quote) => ({ name, file, line: n, quote, fields: [] });
    const found = {
      from: type('Order', 'order.ts', 8, 'export interface Order {'), to: type('PickIn', 'main.py', 14, 'class PickIn(BaseModel):'), why: 'Paid orders get picked.',
      route: { method: 'POST', path: '/v1/picks', file: 'main.py', line: 68, quote: '@app.post("/v1/picks", status_code=201)' },
      only: [{ value: 'status', is: 'is', arg: 'paid' }, { value: 'region', is: 'is', arg: 'north' }],
    };
    mkdirSync(join(work, 'bin'));
    writeFileSync(join(work, 'bin/claude'), `#!${process.execPath}
const a = process.argv.slice(2), schema = a[a.indexOf('--json-schema') + 1];
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
const scout = schema.includes('"route"') && !schema.includes('"rules"');
if (scout && !(schema.includes('"starts_with"') && require('fs').readFileSync('brief.md', 'utf8').includes('only the paid ones'))) process.exit(9);
console.log(JSON.stringify({ is_error: false, subtype: 'success', total_cost_usd: 0.01, structured_output: scout ? ${JSON.stringify(found)} : schema.includes('"rules"') ? { rules: [], route: { method: '', path: '' }, emit: { file: '', line: 1, quote: '', record: '', key: '' } } : { answers: [] } }));
`);
    chmodSync(join(work, 'bin/claude'), 0o755);
    const env = { PATH: join(work, 'bin'), HOME: work, BLOODLINE_HOME: join(work, 'home') };
    const words = await connect([['What should happen', 'Pick orders, only the paid ones']], 'asked', ['--agent', 'claude'], env, 'Should every item become');
    assert.match(words, /Only those where status is paid\./, words);
    assert.match(words, /It would only send those where region is north, but the code doesn't show that/, words);
    const asked = () => JSON.parse(readFileSync(join(work, 'asked/contract.json'), 'utf8'));
    assert.deepEqual(asked().only, [{ value: 'status', is: 'is', arg: 'paid', status: 'confirm' }], words);
    assert.match(await says('run', 'asked'), /the condition "status is paid" waits for your yes/);
    const again = await connect([], 'asked', [], env, 'Where does depot answer');
    assert.match(again, /only 1 {2}status is paid\n/, again);
    assert.equal(asked().only[0].status, 'ok', again);
    said('a wish in plain words brings a condition: it stands on the page of the rules, and nothing runs before the yes; one that the code doesn\'t show is said and left out');
  }

  let d = await depot(), b = await bloodline();
  await state({ customers: { 'ada@example.com': 'C7' } });
  shop = run(process.execPath, ['--no-warnings', 'orders.ts'], 'shop', ['pipe', 'pipe', 'pipe']);
  lines = createInterface({ input: shop.stdout })[Symbol.asyncIterator]();

  await does('createOrder', order('1', 'open', [line('a'), line('b')]));
  await settled(0, 1);
  let now = await state();
  assert.deepEqual([now.looked, now.asked, heard.length], [[], [], 0]);
  assert.match(await says('status', 'link'), /0 pending, 0 sent, 0 failed\n1 left out by the conditions/);
  await does('createOrder', order('2', 'paid', [line('a', 'mug', 3), line('b', 'pot'), line('c/1', 'pan')]));
  await settled(1, 1);
  now = await state();
  assert.deepEqual(Object.values(now.picks).map((p) => [p.customer_id, p.order_ref, p.sku, p.quantity, p.net_price, p.rate]), [['C7', '000002', 'mug', 3, 10, 1.5], ['C7', '000002', 'pot', 1, 10, 1.5], ['C7', '000002', 'pan', 1, 10, 1.5]]);
  assert.deepEqual(now.asked, [['POST', 'link:2/a'], ['POST', 'link:2/b'], ['POST', 'link:2/c%2F1']]);
  assert.deepEqual([now.looked, heard], [['ada@example.com'], [['/rate/EUR', '']]]);
  said('an open order stays out, and nothing is looked up for it; each line of a paid one is a pick with its own key, the customer is asked for once, and only the depot gets the key');

  await does('changeOrder', '1', { status: 'paid' });
  await settled(2, 0);
  assert.equal((await picks('1')).length, 2);
  await does('changeOrder', '1', { status: 'cancelled' });
  await settled(2, 1);
  assert.equal((await picks('1')).length, 2);
  assert.match(await says('status', 'link'), /1 left out by the conditions, 1 of them after an earlier version was delivered, which stays as it is/);
  said('an order that is paid later goes then; one that is cancelled after that changes nothing in the depot, and status says so');

  // The customers are closed, then the whole depot is off, then it's back.
  await state({ closed: true, asked: [], looked: [] });
  await does('createOrder', order('3', 'paid', [line('a'), line('b')]));
  await until('two tries', async () => (await state()).looked.length >= 2);
  assert.deepEqual([(await state()).asked, (await counts()).pending], [[], 1]);
  await stop(d);
  await until('no answer', () => /retry 3 in \d+ s \(a: lookup customer: no answer/.test(log));
  assert(!/ada@example|k-1/.test(log), log);
  d = await depot();
  await state({ closed: false });
  await settled(3, 1);
  assert.deepEqual((await state()).asked, [['POST', 'link:3/a'], ['POST', 'link:3/b']]);
  said('while the lookup fails or the depot is off the order waits, nothing goes without its customer, and then it goes once');

  await does('createOrder', order('4', 'paid', [line('a')], 'bob@example.com'));
  await settled(3, 1, 1);
  assert.match(await says('status', 'link'), /4: lines\[\] a: @customer: nothing was found at http:\/\/127\.0\.0\.1:8005\/v1\/customers\?email=\{email\}, in data\[\]/);
  await state({ customers: { 'ada@example.com': 'C7', 'bob@example.com': 'C8' } });
  await says('retry', 'link');
  await settled(4, 1);
  assert.equal((await picks('4'))[0].customer_id, 'C8');
  said('an order whose customer isn\'t there stops with the reason, and goes when the customer is');

  // Killed halfway through an order, twice.
  await state({ slow: 0.12, asked: [] });
  const many = Array.from({ length: 24 }, (_, i) => line(`n${i}`));
  await does('createOrder', order('5', 'paid', many));
  for (const n of [7, 15]) {
    await until(`${n} picks`, async () => (await picks('5')).length >= n);
    await stop(b);
    b = await bloodline();
  }
  await settled(5, 1);
  now = await state({ slow: 0 });
  assert.deepEqual((await picks('5')).map((p) => p.sku).sort(), many.map((l) => l.sku).sort());
  const times = new Map();
  for (const [, key] of now.asked) times.set(key, (times.get(key) ?? 0) + 1);
  const twice = [...times.values()].filter((n) => n > 1);
  assert(times.size === 24 && twice.length <= 2 && twice.every((n) => n === 2 || n === 3), JSON.stringify([...times]));
  said(`killed twice halfway through 24 lines: 24 picks, and only what was on its way was asked again (${now.asked.length} requests)`);

  await state({ asked: [] });
  await does('changeOrder', '2', { lines: [line('b', 'pot'), line('new', 'lid'), line('a', 'mug', 5)] });
  await settled(6, 1);
  now = await state();
  assert.deepEqual(now.asked, [['POST', 'link:2/new'], ['PATCH', 'link:2#2/a']]);
  assert.deepEqual((await picks('2')).map((p) => [p.sku, p.quantity]), [['mug', 5], ['pot', 1], ['pan', 1], ['lid', 1]]);
  assert.match(await says('status', 'link'), /1 item is no longer in the list that made a record of it, and what it became stays in the destination/);
  said('of a changed order only the new line and the changed one go, whatever their place; the pick of the line that is gone stays, and status says so');

  await does('createOrder', order('6', 'paid', [line('a'), line('b', 'BROKEN'), line('c')]));
  await settled(6, 1, 1);
  assert.equal((await picks('6')).length, 2);
  assert.match(await says('status', 'link'), /6: lines\[\] b: the destination answered 422: nobody makes that any more/);
  await state({ asked: [] });
  await does('changeOrder', '6', { lines: [line('a'), line('b', 'fixed'), line('c')] });
  await settled(7, 1);
  assert.deepEqual((await state()).asked, [['POST', 'link:6/b']]);
  said('a line that is refused doesn\'t hold up the others, and goes alone once it\'s put right');

  // The condition is loosened while it runs; what it left out is asked for again.
  writeFileSync(join(work, 'link/contract.json'), JSON.stringify({ ...contract(), only: [{ value: 'status', is: 'one_of', arg: 'paid, open' }] }));
  await does('createOrder', order('7', 'open', [line('a')]));
  await settled(8, 1);
  await does('createOrder', order('8', 'cancelled', [line('a')]));
  await settled(8, 2);
  writeFileSync(join(work, 'link/contract.json'), JSON.stringify({ ...contract(), only: [] }));
  await until('the new contract', () => log.split('contract.json changed').length === 3);
  assert.match(await says('retry', 'link', '--left'), /2 records that were left out/);
  await settled(10, 0);
  assert.equal((await picks('8')).length, 1);
  said('after a condition is changed, what it left out can be asked for again');

  writeFileSync(join(work, 'link/contract.json'), JSON.stringify({ ...contract(), only: c.only }));
  // Records that Bloodline reads by itself, and those that are posted to it, go the same way.
  await stop(b);
  const own = (dir, start) => {
    mkdirSync(join(work, dir));
    writeFileSync(join(work, dir, 'key'), 'k-1\n');
    writeFileSync(join(work, dir, 'contract.json'), JSON.stringify({ ...contract(), name: dir, scope: dir, only: c.only, start }));
    return run(exe, ['run', dir], '.');
  };
  const sent = async (dir) => (await state()).asked.filter(([, key]) => key.startsWith(dir + ':')).map(([how, key]) => `${how} ${key}`);
  const holds = (dir, line) => log.split(`${dir}: ${line}`).length - 1;
  await state({ asked: [] });
  listed = [order('20', 'open', [line('a')]), order('21', 'paid', [line('a'), line('b')])];
  b = own('polled', { by: 'poll', every: '1s', url: `${RATES}/orders`, key: 'id', all: true });
  await until('the paid one', async () => (await sent('polled')).length === 2);
  await until('the open one', () => holds('polled', 'left out 20') === 1);
  await new Promise((r) => setTimeout(r, 2500));
  assert.deepEqual([holds('polled', 'left out 20'), await sent('polled')], [1, ['POST polled:21/a', 'POST polled:21/b']], log);
  listed[0] = order('20', 'paid', [line('a')]);
  await until('the one that is paid now', async () => (await sent('polled')).includes('POST polled:20/a'));
  listed[1] = order('21', 'cancelled', [line('a')]);
  await until('the one that is cancelled', () => holds('polled', 'left out 21#2') === 1);
  assert.match(await says('retry', 'polled', '--left'), /^1 record that was left out/);
  await until('it was held again', () => holds('polled', 'left out 21#2') === 2);
  assert.equal((await sent('polled')).length, 3);
  assert.match(await says('try', 'polled'), /"sku": "sku-a"/);
  await stop(b);
  // Killed in the middle of the first look, over a long list, and then over the whole of it.
  const old = Array.from({ length: 3000 }, (_, i) => order(`o${i}`, i % 3 ? 'open' : 'paid', [line('a')]));
  listed = old;
  slowly = 1500;
  looks = 0;
  b = own('first', { by: 'poll', every: '1s', url: `${RATES}/orders`, key: 'id' });
  await until('it is being read', () => looks > 0);
  await stop(b);
  slowly = 0;
  b = run(exe, ['run', 'first'], '.');
  await until('the first look', () => holds('first', '1000 records were at') === 1 && log.includes('and 2000 more when they meet the conditions'));
  assert(statSync(join(work, 'first/events.db')).size < 2_000_000);
  assert.deepEqual([await sent('first'), (await counts()).left, (await counts()).pending], [[], 2000, 0]);
  listed = old.map((o, i) => (i === 1 ? { ...o, status: 'paid' } : i === 0 ? { ...o, lines: [line('a', 'other')] } : o)).concat(order('new', 'paid', [line('a')]));
  await until('the one that is paid now, and the new one', async () => (await sent('first')).length === 2);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual((await sent('first')).sort(), ['POST first:new/a', 'POST first:o1/a']);
  assert.match(await says('status', 'first'), /1999 left out by the conditions\n1 record from before the integration changed, and was left alone/);
  said('of 3000 orders at the first look the 1000 paid ones stay out for good, and one of the 2000 open ones goes when it is paid; also after a kill in the middle');
  await stop(b);
  b = own('posted', { by: 'webhook', url: '/hooks/shop', key: 'id', sign: 'none' });
  const post = async (o) => { const r = await fetch(`http://127.0.0.1:${contract().port}/hooks/shop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }); return r.status; };
  await until('it listens', async () => (await post(order('30', 'open', [line('a')]))) === 202);
  await until('that it stays out', () => holds('posted', 'left out 30') === 1);
  assert.deepEqual([await post(order('30', 'open', [line('a')])), await post(order('30', 'paid', [line('a'), line('b')]))], [200, 202]);
  await until('its picks', async () => (await sent('posted')).length === 2);
  assert.deepEqual(await sent('posted'), ['POST posted:30/a', 'POST posted:30/b']);
  assert.equal((await picks('30'))[0].customer_id, 'C7');
  for (const dir of ['link', 'polled', 'posted']) assert(!readFileSync(join(work, dir, 'events.db')).includes('hush'), dir);
  said('orders that are read from a list or posted go through the same conditions, lookups and lines; one left out is looked at again only when it changes');

  writeFileSync(join(work, 'record.json'), JSON.stringify(order('9', 'paid', [line('a', 'cup', 2)])));
  await state({ asked: [] });
  const tried = await says('try', 'link', 'record.json');
  assert.match(tried, /"sku": "cup"/);
  assert.match(tried, /lines\[\] a: @customer is \{"id":"C7"\}/);
  assert.match(tried, /lines\[\] a: status is paid: yes/);
  writeFileSync(join(work, 'record.json'), JSON.stringify(order('9', 'open', [line('a')])));
  assert.match(await says('try', 'link', 'record.json'), /left out, since this doesn't hold: status is paid/);
  assert.deepEqual((await state()).asked, []);
  assert.match(await says('check', 'link'), /^0 breaks/m);
  writeFileSync(join(work, 'shop/order.ts'), FILES['shop/order.ts'].replace("'paid'", "'settled'").replace('  email: string;\n', ''));
  const broken = await says('check', 'link');
  assert.match(broken, /! from status can't be paid any more, and the condition "status is paid" asks for it: now it's one of open, settled, cancelled/);
  assert.match(broken, /! from email is gone, and the lookup customer/);
  said('try shows what is looked up and what a condition says, without sending; check finds a status and a value that only they use');
} finally {
  await Promise.all([...running].map(stop));
  rates.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
