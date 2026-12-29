// node demo/test-start.mjs : connects a shop whose code nobody touches to a depot. First Bloodline reads the shop's list, page by page,
// while processes are killed and the shop is off; then signed messages are posted to it, and forged and stale ones are refused.
// It needs FastAPI as the other demos do, uses ports 8005, 8006 and two from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { request } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILES = {
  // Newest first, five to a page: while it is read, new sales push the others on to the next page.
  'shop/main.py': `import json
import os
import time

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

app = FastAPI()
STATE = "state.json"


class Sale(BaseModel):
    id: int
    code: str
    note: str
    password_hash: str
    updated_at: str


class SalePage(BaseModel):
    rows: list[Sale]


def state() -> dict:
    return json.load(open(STATE)) if os.path.exists(STATE) else {"sales": {}, "asked": [], "key": "shop-s3cret"}


def keep(s: dict) -> None:
    with open(STATE + ".new", "w") as out:
        json.dump(s, out)
    os.replace(STATE + ".new", STATE)


@app.get("/api/sales")
def sales(request: Request, updated_since: str = "", page: int = 1) -> SalePage:
    s = state()
    if request.headers.get("authorization") != "Bearer " + s["key"]:
        raise HTTPException(401, f"not {request.headers.get('authorization')}")
    s["asked"].append([time.time(), updated_since, page])
    keep(s)
    rows = [x for x in s["sales"].values() if x["updated_at"] >= updated_since]
    rows.sort(key=lambda x: (x["updated_at"], x["id"]), reverse=True)
    return SalePage(rows=rows[(page - 1) * 5:page * 5])


@app.get("/api/sales/{id}")
def sale(id: int) -> Sale:
    return state()["sales"][str(id)]


@app.post("/test")
async def change(request: Request) -> dict:
    s, said = state(), await request.json()
    for i, note in said.pop("notes", {}).items():
        now = time.time()
        at = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + f".{int(now * 1000) % 1000:03}Z"
        s["sales"][i] = {"id": int(i), "code": f"S-{i}", "note": note, "password_hash": "scrypt-x", "updated_at": at}
    s.update(said)
    keep(s)
    return s


uvicorn.run(app, host="127.0.0.1", port=8005)
`,
  'depot/main.py': `import json
import os

import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI()
KEPT = "parcels.jsonl"


class ParcelIn(BaseModel):
    code: str
    note: str


def parcels() -> list[dict]:
    return [json.loads(line) for line in open(KEPT)] if os.path.exists(KEPT) else []


@app.get("/parcels")
def all_parcels() -> list[dict]:
    return parcels()


@app.post("/parcels", status_code=201)
async def add_parcel(parcel: ParcelIn) -> dict:
    made = {"id": len(parcels()) + 1, **parcel.model_dump()}
    with open(KEPT, "a") as out:
        out.write(json.dumps(made) + "\\n")
    return made


@app.patch("/parcels/{id}")
async def change_parcel(id: int, parcel: ParcelIn) -> dict:
    made = {"id": id, **parcel.model_dump()}
    with open(KEPT, "a") as out:
        out.write(json.dumps(made) + "\\n")
    return made


uvicorn.run(app, host="127.0.0.1", port=8006)
`,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-start-'));
const SHOP = 'http://127.0.0.1:8005', DEPOT = 'http://127.0.0.1:8006', running = new Set();
let log = '';
const run = (cmd, args, cwd) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { if (cmd === exe) log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const shop = () => run('python', ['-B', 'main.py'], 'shop'), depot = () => run('python', ['-B', 'main.py'], 'depot');
const until = async (what, test, ms = 25000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-3000)}`); await new Promise((r) => setTimeout(r, 50)); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const change = async (said = {}) => (await fetch(SHOP + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(said) })).json();
const parcels = async () => (await fetch(DEPOT + '/parcels')).json();
const contract = (dir) => JSON.parse(readFileSync(join(work, dir, 'contract.json'), 'utf8'));
const status = async (dir) => (await fetch(`http://127.0.0.1:${contract(dir).port}/status`)).json();
const asks = (...args) => { const r = spawnSync(exe, args, { cwd: work, encoding: 'utf8', input: '' }); return { code: r.status, text: r.stdout + r.stderr }; };
const said = (s) => console.log('ok  ' + s);
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (dir, words) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'shop', 'depot', dir], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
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
/** How often each parcel was made or changed to what it says, and never the same twice. */
const arrived = async (want) => { const have = (await parcels()).map((p) => `${p.code} ${p.note}`); assert.equal(new Set(have).size, have.length, have.join()); return want.every((w) => have.includes(w)); };

try {
  for (const [name, text] of Object.entries(FILES)) { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); }
  const talk = await connect('link', [['How often', '1s'], ['Does shop want a key', 'Authorization: Bearer'], ['Start it now', 'n']]);
  assert.match(talk, /ask shop for them by itself, at GET \/api\/sales .*the records are in rows, id tells them apart, updated_since asks for what changed, page turns the pages/, talk);
  assert.deepEqual(contract('link').start, { by: 'poll', every: '1s', url: SHOP + '/api/sales', items: 'rows', key: 'id', since: 'updated_since=updated_at', pages: 'page page', all: false, sign: '', type: '', types: [] });
  assert.equal(contract('link').from.auth, 'Authorization: Bearer {key}');
  assert.equal(readFileSync(join(work, 'shop/main.py'), 'utf8'), FILES['shop/main.py']);
  assert.match(asks('run', 'link').text, /shop wants a key: write it in link\/from\/key/);
  writeFileSync(join(work, 'link/from/key'), 'shop-s3cret\n');
  const none = asks('sender', 'link');
  assert(none.code === 0 && none.text.includes('shop has no sender'), none.text);
  assert.equal(asks('check', 'link').code, 0, asks('check', 'link').text);
  said('the code has no place to send from, so one question makes Bloodline read the list that it found; not a line goes into the shop');

  let s = shop(), d = depot();
  await until('the apps', async () => (await change()) && (await parcels()));
  await change({ notes: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 'old'])) });
  const shown = asks('try', 'link');
  assert.deepEqual([shown.code, JSON.parse(shown.text)], [0, { code: 'S-12', note: 'old' }]);
  let b = run(exe, ['run', 'link'], '.');
  await until('the first look', () => log.includes('12 records were at'));
  await change({ notes: { 13: 'new' } });
  await until('a new one', () => arrived(['S-13 new']));
  await change({ notes: { 13: 'paid', 3: 'moved' } });
  await until('its change', () => arrived(['S-13 paid']));
  await until('one left alone', () => asks('status', 'link').text.includes('1 record from before the integration changed, and was left alone'));
  // Seen again with another password and time, and with nothing else.
  await change({ notes: { 13: 'paid' } });
  await wait(1200);
  const { asked } = await change();
  await change({ asked: [] });
  await wait(3500);
  const looks = (await change()).asked.filter(([, , page]) => page === 1).map(([t]) => t);
  assert(looks.length > 1 && looks.length < 5 && looks.slice(1).every((t, i) => t - looks[i] > 0.9), looks.join());
  assert(asked.some(([, since]) => since !== ''));
  assert.deepEqual((await parcels()).map((p) => [p.id, p.code, p.note]), [[1, 'S-13', 'new'], [1, 'S-13', 'paid']]);
  assert.equal((await status('link')).counts.failed, 0);
  said('12 that were there stay out, a new one arrives, its change goes to the same parcel, and one seen again unchanged sends nothing; a look every second');

  // New ones all the time, while each process is killed in turn.
  const want = [];
  for (let round = 0; round < 6; round++) {
    const notes = {};
    for (let i = 0; i < 12; i++) { const k = 100 + want.length; notes[k] = `r${round}`; want.push(`S-${k} r${round}`); }
    await change({ notes });
    await wait(150 + 130 * round);
    if (round % 3 === 0) { await stop(b); b = run(exe, ['run', 'link'], '.'); }
    if (round % 3 === 1) { await stop(s); s = shop(); await until('the shop', () => change()); }
    if (round % 3 === 2) { await stop(d); d = depot(); await until('the depot', parcels); }
  }
  await until(`${want.length} of them`, () => arrived(want));
  said(`${want.length} new ones over many pages of five, with Bloodline, the shop and the depot killed in turn: each arrives, once`);

  await stop(s);
  const down = await until('that it says so', async () => { const v = (await status('link')).start; return /can't read http:\/\/127\.0\.0\.1:8005\/api\/sales: no answer.*Tried [3-9] times, next at/.test(v) && v; });
  assert.match(asks('status', 'link').text, /can't read .*Tried \d+ times/);
  s = shop();
  await until('the shop', () => change());
  await change({ notes: { 300: 'late' }, key: 'another' });
  await until('that the key is wrong', async () => (await status('link')).start.includes('it answered 401: not Bearer ***'), 40000);
  await change({ key: 'shop-s3cret' });
  await until('what came meanwhile', () => arrived(['S-300 late']), 60000);
  await until('that all is well', async () => (await status('link')).start.startsWith('reading '));
  said(`the shop off, then with another key: it's asked again with growing waits, and status says why (${down.slice(0, 60)}..)`);
  await stop(b);

  // The same shop, by messages.
  const words = await connect('hook', [['How often', 'webhook'], ['How are the messages signed', 'hex X-Shop-Signature'], ['Which messages count', 'kind = sale.made, sale.changed'], ['Write them', 'y']]);
  assert.match(words, /They go to http:\/\/127\.0\.0\.1:\d+\/hooks\/shop/, words);
  mkdirSync(join(work, 'hook/from'), { recursive: true });
  writeFileSync(join(work, 'hook/from/key'), 'hook-s3cret\n');
  const file = join(work, 'hook/contract.json'), edit = (start) => { const c = contract('hook'); writeFileSync(file, JSON.stringify({ ...c, start: { ...c.start, ...start } })); };
  edit({ items: 'sale' });
  b = run(exe, ['run', 'hook'], '.');
  await until('bloodline', () => status('hook'));
  const port = contract('hook').port, HOOK = `http://127.0.0.1:${port}/hooks/shop`;
  const post = async (body, headers) => { const r = await fetch(HOOK, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }); return [r.status, await r.text()]; };
  const hmac = (text, how = 'hex', key = 'hook-s3cret') => createHmac('sha256', key).update(text).digest(how);
  const message = (id, note, kind = 'sale.made', more = {}) => JSON.stringify({ kind, sale: { id, code: `H-${id}`, note, password_hash: 'scrypt-x' }, ...more }, null, 1);
  const signed = (text) => post(text, { 'x-shop-signature': hmac(text) });
  assert.deepEqual(await signed(message(1, 'caffè')), [202, 'accepted']);
  await until('the message', () => arrived(['H-1 caffè']));
  assert.deepEqual(await signed(message(1, 'caffè')), [200, 'nothing new']);
  assert.equal((await signed(message(1, 'moved', 'sale.changed')))[0], 202);
  await until('its change', () => arrived(['H-1 moved']));
  assert.deepEqual(await signed(message(2, 'gone', 'sale.deleted')), [200, 'not one of the types to take']);
  const good = message(3, 'forged');
  for (const h of [{}, { 'x-shop-signature': '' }, { 'x-shop-signature': hmac(good, 'hex', 'a guess') }, { 'x-shop-signature': hmac(message(3, 'other')) }, { 'x-shop-signature': hmac(good, 'base64') }, { 'x-shop-signature': hmac(good).slice(0, 62) }]) assert.equal((await post(good, h))[0], 401);
  assert.match(asks('status', 'hook').text, /The last one refused, at \S+: its signature doesn't match/);
  assert.equal((await signed('{"kind": "sale.made", "sale": {}}'))[0], 400);
  assert.equal((await fetch(`http://127.0.0.1:${port}/hooks/other`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404);
  // Accepted means kept: the process dies at once.
  const last = await signed(message(4, 'kept'));
  await stop(b);
  assert.equal(last[0], 202);
  b = run(exe, ['run', 'hook'], '.');
  await until('what was accepted', () => arrived(['H-4 kept']));
  said('signed messages become parcels, once, also when Bloodline dies right after; six forged ones are refused and status says so');

  // As Stripe signs them.
  edit({ sign: 'stripe', since: 'created' });
  const now = () => Math.floor(Date.now() / 1000), stripe = (text, t = now()) => post(text, { 'stripe-signature': `t=${t},v1=${hmac('old one')},v1=${hmac(`${t}.${text}`)}` });
  const base = now(), first = message(5, 'second', 'sale.made', { created: base });
  assert.equal((await stripe(first))[0], 202);
  const stale = await stripe(message(6, 'stale', 'sale.made', { created: base }), now() - 400);
  assert.equal(stale[0], 401);
  assert.match(stale[1], /signed more than 5 minutes ago/);
  assert.equal((await stripe(message(6, 'early', 'sale.made', { created: base }), now() + 400))[0], 401);
  assert.equal((await post(first, { 'x-shop-signature': hmac(first) }))[0], 401);
  assert.equal((await stripe(message(5, 'first', 'sale.made', { created: base - 60 })))[1], 'nothing new');
  await until('the later one', () => arrived(['H-5 second']));
  said("Stripe's form: a stale one and one from the future are refused, and an older message that comes late doesn't undo a later one");

  // From outside, a proxy gives another Host: fine when it's signed, never when it isn't.
  const from = (host, text, headers) => new Promise((done, fail) => { const q = request(HOOK, { method: 'POST', headers: { host, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), ...headers } }, (r) => { r.resume(); done(r.statusCode); }); q.on('error', fail); q.end(text); });
  edit({ sign: 'base64 X-Shop-Signature', since: '' });
  const outside = message(7, 'outside');
  assert.equal(await from('hooks.example.com', outside, { 'x-shop-signature': hmac(outside, 'base64') }), 202);
  edit({ sign: '' });
  assert.equal((await post(message(8, 'nobody'), {}))[0], 503);
  edit({ sign: 'none' });
  assert.equal(await from('hooks.example.com', message(8, 'nobody'), {}), 403);
  assert.equal((await post(message(8, 'nobody'), {}))[0], 202);
  await until('both', () => arrived(['H-7 outside', 'H-8 nobody']));
  assert(!(await parcels()).some((p) => /forged|stale|early|gone|first$/.test(p.note)));
  said('through a proxy with another name when signed; unsigned ones only when the contract says so, and then only from this computer');

  await stop(b);
  for (const dir of ['link', 'hook']) for (const f of readdirSync(join(work, dir), { recursive: true }).filter((f) => !f.startsWith('from') && statSync(join(work, dir, f)).isFile())) { const t = readFileSync(join(work, dir, f)); assert(!['shop-s3cret', 'hook-s3cret', 'scrypt-x'].some((x) => t.includes(x)), f); }
  assert(!/s3cret|scrypt-x/.test(log), log);
  assert(!existsSync(join(work, 'shop/send_to_bloodline.py')));
  said('no key, secret or value that no rule uses in the contracts, the queues or the log');
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
