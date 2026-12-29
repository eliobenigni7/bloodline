// node demo/test-changes.mjs : connects a shop to a depot and changes orders that were delivered before, and tests that each change reaches
// the parcel that the order became, in order and with the depot or Bloodline off, and that an order from before the integration makes nothing.
// It needs FastAPI as the other demos do, uses port 8004 and one from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILES = {
  'shop/order.ts': `export interface Order {
  id: string;
  buyerName: string;
  city: string;
  note?: string;
  status: 'open' | 'paid' | 'shipped';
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

export async function setStatus(id: string, status: Order['status']): Promise<void> {
  const order = await ordersRepository.findById(id);
  order.status = status;
  await ordersRepository.save(order);
}

export async function moveOrder(id: string, city: string): Promise<Order> {
  const order = await ordersRepository.findById(id);
  if (order.status === 'shipped') throw new Error('gone already');
  const moved = await ordersRepository.save({ ...order, city });
  return moved;
}

const does: Record<string, (...a: any[]) => Promise<unknown>> = { createOrder, setStatus, moveOrder };
for await (const line of createInterface({ input: process.stdin })) {
  const [what, ...args] = JSON.parse(line);
  await does[what](...args);
  console.log('done');
}
`,
  'depot/main.py': `import json
import os

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from typing import Literal, Optional

app = FastAPI()
STATE = "state.json"


class ParcelIn(BaseModel):
    buyer_name: str
    city: str


class ParcelPatch(BaseModel):
    city: Optional[str] = None
    status: Optional[Literal["WAITING", "READY", "GONE"]] = None


class Parcel(BaseModel):
    parcel_code: str
    buyer_name: str
    city: str


def state() -> dict:
    return json.load(open(STATE)) if os.path.exists(STATE) else {"parcels": {}, "asked": [], "bad": ""}


def keep(s: dict) -> None:
    with open(STATE + ".new", "w") as out:
        json.dump(s, out)
    os.replace(STATE + ".new", STATE)


@app.post("/v1/parcels", status_code=201)
async def add_parcel(parcel: ParcelIn) -> Parcel:
    s = state()
    s["asked"].append("POST")
    if parcel.city == s["bad"]:
        keep(s)
        raise HTTPException(422, "nobody drives there")
    code = f"P/{len(s['parcels']) + 1}"
    s["parcels"][code] = {**parcel.model_dump(), "status": "WAITING", "was": []}
    keep(s)
    return Parcel(parcel_code=code, **parcel.model_dump())


@app.patch("/v1/parcels/{parcel_code:path}")
async def change_parcel(parcel_code: str, change: ParcelPatch) -> dict:
    s = state()
    s["asked"].append("PATCH " + parcel_code)
    if parcel_code not in s["parcels"]:
        raise HTTPException(404, "no such parcel")
    p = s["parcels"][parcel_code]
    p.update(change.model_dump(exclude_unset=True))
    p["was"].append(p["status"])
    keep(s)
    return {"ok": True}


@app.post("/test")
async def test(request: Request) -> dict:
    s = {**state(), **await request.json()}
    keep(s)
    return s


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8004)
`,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-changes-'));
const DEPOT = 'http://127.0.0.1:8004', running = new Set();
let log = '';
const run = (cmd, args, cwd, stdio = ['ignore', 'ignore', 'pipe']) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio }); c.stderr.on('data', (d) => { if (cmd !== 'python') log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log}\n${JSON.stringify(await state().catch(() => ''))}`); await new Promise((r) => setTimeout(r, 50)); } };
const state = async (now = {}) => (await fetch(DEPOT + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(now) })).json();
const contract = () => JSON.parse(readFileSync(join(work, 'link/contract.json'), 'utf8'));
const counts = async () => (await (await fetch(`http://127.0.0.1:${contract().port}/status`)).json()).counts;
const says = (...args) => spawnSync(exe, args, { cwd: work, encoding: 'utf8' }).stdout;
const said = (s) => console.log('ok  ' + s);
const depot = async () => { const d = run('python', ['-B', 'main.py'], 'depot'); await until('the depot', () => state()); return d; };
const bloodline = async () => { const b = run(exe, ['run', 'link'], '.'); await until('bloodline', counts); return b; };
let shop, lines;
const open = () => { shop = run(process.execPath, ['--no-warnings', 'orders.ts'], 'shop', ['pipe', 'pipe', 'pipe']); lines = createInterface({ input: shop.stdout })[Symbol.asyncIterator](); };
const does = async (...what) => { shop.stdin.write(JSON.stringify(what) + '\n'); assert.equal((await lines.next()).value, 'done', log); };
const order = (id, city = 'Rome') => ({ id, buyerName: `Buyer ${id}`, city, status: 'open' });
const parcel = async (id) => Object.entries((await state()).parcels).find(([, p]) => p.buyer_name === `Buyer ${id}`);
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (words) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'shop', 'depot', 'link'], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  c.stdout.on('data', (d) => {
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
  writeFileSync(join(work, 'shop/orders.json'), JSON.stringify([order('old')]));
  const talk = await connect([['should shop send', 'order'], ['become in depot', 'parcel'], ['open becomes', 'WAITING'], ['paid becomes', 'READY'], ['shipped becomes', 'GONE'], ['Start it now', 'n']]);
  assert(/^Done: every/m.test(talk), talk);
  assert.match(talk, /depot can change it later too, at PATCH \/v1\/parcels\/\{parcel_code/, talk);
  assert.match(talk, /and what changes in it later too/, talk);
  // The shop has no endpoint for what the depot might bring back: that is one line, and no question.
  assert.match(talk, /^Nothing comes back from depot: I found no endpoint of shop that changes one order by its id\.$/m, talk);
  const c = contract();
  assert.equal(c.to.change.url, DEPOT + '/v1/parcels/{@id}');
  assert.equal(c.to.change.id, 'parcel_code');
  assert.deepEqual(c.to.change.fields.filter((r) => r.status === 'ok').map((r) => r.to), ['city', 'status']);
  const code = readFileSync(join(work, 'shop/orders.ts'), 'utf8');
  assert.equal(code.match(/await sendToBloodline\(order, String\(order\.id\)\);/g).length, 1, code);
  assert.equal(code.match(/await sendToBloodline\.change\((order|moved), String\(\1\.id\)\);/g).length, 2, code);
  said('both places that change an order are found, the endpoint that changes a parcel, and the status that only a change has');

  let d = await depot(), b = await bloodline();
  open();
  await does('createOrder', order('1'));
  await until('the parcel', () => parcel('1'));
  await does('setStatus', '1', 'paid');
  await until('ready', async () => (await parcel('1'))[1].status === 'READY');
  await does('moveOrder', '1', 'Milan');
  await until('moved', async () => (await parcel('1'))[1].city === 'Milan');
  const asked = (await state()).asked;
  assert.deepEqual(asked, ['POST', 'PATCH P/1', 'PATCH P/1']);
  said('an order that is paid and moved changes the parcel that it became');

  await does('setStatus', 'old', 'paid');
  await does('setStatus', '1', 'paid');
  await until('taken in', () => /1 record from before the integration changed, and was left alone/.test(says('status', 'link')));
  assert.deepEqual((await state()).asked, asked);
  assert.deepEqual(await counts(), { pending: 0, sent: 3, failed: 0 });
  said('an order from before the integration makes no parcel, and one saved again as it was asks for nothing');

  await stop(d);
  for (let i = 2; i < 12; i++) await does('createOrder', order(String(i)));
  for (let i = 2; i < 12; i++) for (const s of ['paid', 'shipped']) await does('setStatus', String(i), s);
  await until('all wait', async () => (await counts()).pending === 30);
  await stop(b);
  await does('moveOrder', '1', 'Turin');
  await stop(shop);
  d = await depot();
  b = await bloodline();
  open();
  await until('10 gone', async () => Object.values((await state()).parcels).filter((p) => p.status === 'GONE').length === 10);
  await until('the last', async () => (await parcel('1'))[1].city === 'Turin');
  const now = await state();
  assert.equal(Object.keys(now.parcels).length, 11);
  for (const p of Object.values(now.parcels).slice(1)) assert.deepEqual(p.was, ['READY', 'GONE']);
  assert.equal((await counts()).failed, 0);
  said('with the depot, the shop and Bloodline off in turn: 10 orders and 20 changes arrive, each in its order and on its parcel');

  await state({ bad: 'Atlantis' });
  await does('createOrder', order('12', 'Atlantis'));
  await until('refused', async () => (await counts()).failed === 1);
  await does('moveOrder', '12', 'Bari');
  await until('made after all', async () => (await parcel('12'))?.[1].city === 'Bari');
  assert.equal((await counts()).failed, 0);
  said('one that was refused is made when a change puts it right');

  await stop(b);
  mkdirSync(join(work, 'other'));
  writeFileSync(join(work, 'other/contract.json'), JSON.stringify({ ...contract(), name: 'other' }));
  const other = run(exe, ['run', 'other'], '.');
  await until('the other', counts);
  await does('createOrder', order('13'));
  await until('told in the log of the shop', () => log.includes('is answered by the integration other, not by link'));
  assert.deepEqual(await counts(), { pending: 0, sent: 0, failed: 0 });
  await stop(other);
  b = await bloodline();
  await until('delivered', () => parcel('13'));
  said('another integration that answers on the same port refuses the order, which waits for its own');
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
