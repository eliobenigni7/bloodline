// node tests/two.mjs : connects one shop to a warehouse and to a CRM, to the CRM twice, all from the same line of its code, and
// tests that each gets every order and nothing of the others while processes are killed.
// Uses ports 3001, 8001, 8002 and three from 8787 on. At the end it stops what it started and deletes the copies.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), demo = join(here, '..', 'demo'), exe = join(here, '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-two-'));
for (const d of ['storefront', 'warehouse']) cpSync(join(demo, d), join(work, d), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
mkdirSync(join(work, 'crm'));
writeFileSync(join(work, 'crm/main.py'), `import json
import os

import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()
KEPT = "deals.jsonl"


class DealIn(BaseModel):
    order_number: str
    email: str
    total_cents: int
    note: str | None = None


@app.get("/deals")
def all_deals() -> list[dict]:
    return [json.loads(line) for line in open(KEPT)] if os.path.exists(KEPT) else []


@app.post("/deals", status_code=201)
def add_deal(deal: DealIn) -> dict:
    with open(KEPT, "a") as out:
        out.write(deal.model_dump_json() + "\\n")
    return {"ok": True}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8002)
`);

const SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001', CRM = 'http://127.0.0.1:8002', running = new Set();
const run = (cmd, args, cwd, env = {}) => { const c = spawn(cmd, args, { cwd: join(work, cwd), env: { ...process.env, ...env }, stdio: 'ignore' }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const shop = () => run(process.execPath, ['--no-warnings', 'src/server.ts'], 'storefront', { PORT: '3001', DATABASE_PATH: 'demo.db' });
const warehouse = () => run('python', ['-B', 'main.py'], 'warehouse', { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') });
const crm = () => run('python', ['-B', 'main.py'], 'crm');
const get = async (url) => (await fetch(url)).json();
const until = async (what, test, ms = 25000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error('never happened: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const order = async (n) => { const r = await fetch(SHOP + '/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: readFileSync(join(here, 'expected', `order-${n}.json`)) }); assert.equal(r.status, 201); return r.json(); };
const said = (s) => console.log('ok  ' + s);
const links = ['integration', 'to-crm', 'to-crm-again'];
const contract = (d) => JSON.parse(readFileSync(join(work, d, 'contract.json'), 'utf8'));
const bloodline = () => run(exe, ['run', ...links], '.');
const status = (d) => get(`http://127.0.0.1:${contract(d).port}/status`);
const waiting = (d) => { const f = join(work, 'storefront/bloodline-unsent', d); return existsSync(f) ? readdirSync(f).filter((n) => n.endsWith('.event')) : []; };
// Enter to everything, but the last question, whether to start it.
const connect = (to, dir, enters, before = '') => { const r = spawnSync(exe, ['connect', 'storefront', to, dir], { cwd: work, encoding: 'utf8', input: before + '\n'.repeat(enters) + 'n\n', timeout: 20000, env: { SystemRoot: process.env.SystemRoot ?? '' } }); assert.match(r.stdout, /^Done: every new Order of storefront goes to /m, r.stdout + r.stderr); return r.stdout; };
const code = () => readFileSync(join(work, 'storefront/src/orders.ts'), 'utf8');
/** What each destination has: one shipment and two deals per order, and nothing else. */
const arrived = async (orders) => {
  const deals = (await get(CRM + '/deals')).map((d) => d.order_number).sort();
  if (deals.length < 2 * orders.length) return false;
  assert.deepEqual(deals, orders.flatMap((o) => [o.orderNumber, o.orderNumber]).sort());
  return (await Promise.all(orders.map((o) => get(`${WH}/shipments?client_reference=${o.orderNumber}`)))).every((l) => { assert(l.length < 2); return l.length === 1; });
};

try {
  // The demo's own contract, from before `scope`, as someone has it who connected the warehouse long ago.
  mkdirSync(join(work, 'integration'));
  const long = JSON.parse(readFileSync(join(demo, 'integration/contract.json'), 'utf8'));
  Object.assign(long, { name: 'integration' });
  Object.assign(long.from, { app: 'storefront' });
  Object.assign(long.to, { app: 'warehouse' });
  writeFileSync(join(work, 'integration/contract.json'), JSON.stringify(long));
  connect('warehouse', 'integration', 2, 'n\n'); // nothing comes back
  connect('crm', 'to-crm', 6);
  connect('crm', 'to-crm-again', 6);
  assert.equal(new Set(links.map((d) => contract(d).port)).size, 3);
  assert.deepEqual(code().split('\n').filter((l) => l.includes('sendToBloodline')), [
    "import { sendToBloodline as sendToBloodlineToCrmAgain } from './send-to-bloodline-to-crm-again.ts';",
    "import { sendToBloodline as sendToBloodlineToCrm } from './send-to-bloodline-to-crm.ts';",
    "import { sendToBloodline } from './send-to-bloodline.ts';",
    '  await sendToBloodline(order, String(order.id));',
    '  await sendToBloodlineToCrm(order, String(order.id));',
    '  await sendToBloodlineToCrmAgain(order, String(order.id));',
  ]);
  const before = code();
  connect('crm', 'to-crm', 1);
  assert.equal(code(), before);
  for (const d of links) { const r = spawnSync(exe, ['check', d], { cwd: work, encoding: 'utf8' }); assert(r.status === 0 && r.stdout.includes('0 breaks (!), 0 to look at (?)'), r.stdout); }
  said('three integrations of one shop, by Enter alone: each with its own port, folder and line, and no line twice');

  let b = bloodline(), s = shop(), w = warehouse(), m = crm();
  await Promise.all([SHOP + '/health', WH + '/health', CRM + '/deals'].map((u) => until(u, async () => (await fetch(u)).ok)));
  await Promise.all(links.map((d) => until(d, () => status(d))));
  const orders = [];
  for (const n of [1, 2, 3, 4]) orders.push(await order(n));
  await until('4 orders everywhere', () => arrived(orders));
  said('4 orders: 4 shipments, and 4 deals from each of the two that lead to the same address');

  await stop(m);                                      // one destination is off: the other doesn't wait for it
  orders.push(await order(1));
  await until('the warehouse alone', async () => (await get(`${WH}/shipments?client_reference=${orders[4].orderNumber}`)).length === 1);
  assert.equal((await status('to-crm')).counts.pending, 1);
  const many = Array.from({ length: 20 }, (_, i) => order(1 + (i % 4)));
  await Promise.race(many);
  await stop(b);                                      // killed while they come in
  orders.push(...await Promise.all(many));
  orders.push(await order(2), await order(3));
  await until('every folder has some', () => links.every((d) => waiting(d).length >= 2));
  await stop(s);
  // As an app has it that still runs the sender from before each had a folder of its own.
  const sender = join(work, 'storefront/src/send-to-bloodline.ts'), now = readFileSync(sender, 'utf8');
  writeFileSync(sender, now.replace('const older = false;\n', ''));
  for (const f of waiting('integration')) renameSync(join(work, 'storefront/bloodline-unsent/integration', f), join(work, 'storefront/bloodline-unsent', f));
  assert.match(spawnSync(exe, ['check', 'to-crm'], { cwd: work, encoding: 'utf8' }).stdout, /^\? storefront\/src\/send-to-bloodline\.ts, of another integration, keeps its records where/m);
  assert.equal(spawnSync(exe, ['sender', 'integration'], { cwd: work, input: '\n' }).status, 0);
  assert.equal(readFileSync(sender, 'utf8'), now.replace('older = false', 'older = true'));
  b = bloodline(), s = shop(), m = crm();
  await until('every order everywhere', () => arrived(orders));
  await until('empty folders', () => ['.', ...links].every((d) => waiting(d).length === 0));
  for (const d of links) { const { counts } = await status(d); assert.deepEqual([d, counts.sent, counts.failed], [d, orders.length, 0]); }
  said(`the CRM, Bloodline and the shop killed: ${orders.length} orders, each once in the warehouse and once from each of the other two, also those that an older sender left`);
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
