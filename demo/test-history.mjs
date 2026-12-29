// node demo/test-history.mjs : a shop with 3000 old orders and a depot that takes many at once. The first look at the shop's list is cut
// halfway, by a kill and by a stop, while new orders come in; then the old ones follow, behind the new ones, through kills, a pause, and a
// depot that refuses some records of a list. It needs Node 22.18 or later and FastAPI, uses ports 8015, 8016 and some from 8787 on, and
// deletes what it makes. A part of them is sent from elsewhere, by somebody with the role for it. At the end the same with files and with a
// table of SQLite.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const FILES = {
  // Newest first, a hundred to a page. `mute` leaves the times out, and `slow` is how long a page takes.
  'shop/main.py': `import asyncio

import uvicorn
from fastapi import FastAPI, Request
from pydantic import BaseModel

app = FastAPI()
SALES: dict[int, dict] = {}
SET = {"slow": 0, "mute": False, "pages": 0}


class Sale(BaseModel):
    id: int
    code: str
    town: str
    created_at: str | None = None
    updated_at: str | None = None


class SalePage(BaseModel):
    rows: list[Sale]


@app.get("/api/sales")
async def sales(updated_since: str = "", page: int = 1) -> SalePage:
    SET["pages"] += 1
    rows = [x for x in SALES.values() if x["updated_at"] >= updated_since]
    rows.sort(key=lambda x: (x["created_at"], x["id"]), reverse=True)
    rows = rows[(page - 1) * 100:page * 100]
    await asyncio.sleep(SET["slow"])
    if SET["mute"]:
        rows = [{"id": x["id"], "code": x["code"], "town": x["town"]} for x in rows]
    return SalePage(rows=rows)


@app.get("/api/sales/{id}")
async def sale(id: int) -> Sale:
    return SALES[id]


@app.post("/test")
async def change(request: Request) -> dict:
    said = await request.json()
    for x in said.pop("sales", []):
        SALES[x["id"]] = {**SALES.get(x["id"], {}), **x}
    SET.update(said)
    return SET


uvicorn.run(app, host="127.0.0.1", port=8015)
`,
  // What it keeps is in a file, since it's killed too. It notes under which name each parcel was brought.
  'depot/main.py': `import asyncio
import json
import os

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

app = FastAPI()
KEPT = "parcels.jsonl"
SET = json.load(open("set.json")) if os.path.exists("set.json") else {"slow": 0, "refuse": True, "answers": []}


class ParcelIn(BaseModel):
    code: str
    town: str


class Parcel(BaseModel):
    id: int
    code: str
    town: str


class ManyIn(BaseModel):
    parcels: list[ParcelIn]


class Told(BaseModel):
    id: int | None = None
    error: str | None = None


class ManyOut(BaseModel):
    results: list[Told]


COUNT = [len(open(KEPT).readlines()) if os.path.exists(KEPT) else 0]


def keep(how: str, key: str, parcel: ParcelIn, id: int = 0) -> int:
    COUNT[0] += 1
    with open(KEPT, "a") as out:
        out.write(json.dumps([how, key, id or COUNT[0], parcel.code, parcel.town]) + "\\n")
    return id or COUNT[0]


def refused(parcel: ParcelIn) -> bool:
    return SET["refuse"] and parcel.town == "Nowhere"


@app.get("/test")
def kept() -> list:
    return [json.loads(line) for line in open(KEPT)] if os.path.exists(KEPT) else []


@app.post("/test")
async def settle(request: Request) -> dict:
    SET.update(await request.json())
    json.dump(SET, open("set.json", "w"))
    return SET


@app.post("/parcels", status_code=201)
async def add_parcel(parcel: ParcelIn, request: Request) -> Parcel:
    if refused(parcel):
        raise HTTPException(422, "no such town")
    id = keep("one", request.headers["idempotency-key"], parcel)
    await asyncio.sleep(SET["slow"])
    return Parcel(id=id, **parcel.model_dump())


@app.post("/parcels/bulk")
async def add_many(many: ManyIn, request: Request) -> ManyOut:
    if SET["answers"]:
        raise HTTPException(SET["answers"].pop(0), "not now")
    out = [Told(error="no such town") if refused(p) else Told(id=keep("list", request.headers["idempotency-key"], p)) for p in many.parcels]
    await asyncio.sleep(SET["slow"])
    return ManyOut(results=out)


@app.patch("/parcels/{id}")
async def change_parcel(id: int, parcel: ParcelIn, request: Request) -> Parcel:
    keep("change", request.headers["idempotency-key"], parcel, id)
    return Parcel(id=id, **parcel.model_dump())


uvicorn.run(app, host="127.0.0.1", port=8016)
`,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-history-'));
const SHOP = 'http://127.0.0.1:8015', DEPOT = 'http://127.0.0.1:8016', running = new Set();
let log = '';
const run = (cmd, args, cwd) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { if (cmd === exe) log += d; }); running.add(c); return c; };
const stop = (c, how = 'SIGKILL') => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill(how); running.delete(c); });
const bloodline = (dir) => run(exe, ['run', dir], '.');
const until = async (what, test, ms = 40000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-3000)}`); await wait(40); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (at, said) => (await fetch(at + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(said) })).json();
const depot = () => run('python', ['-B', 'main.py'], 'depot');
const contract = (dir) => JSON.parse(readFileSync(join(work, dir, 'contract.json'), 'utf8'));
const asks = (...args) => { const r = spawnSync(exe, args, { cwd: work, encoding: 'utf8', input: '' }); return { code: r.status, out: r.stdout, text: r.stdout + r.stderr }; };
const said = (s) => console.log('ok  ' + s);
const iso = (t) => new Date(t).toISOString();
/** What came to the depot from one integration: how, under which key, the id there, the order's code and its town. */
const kept = async (dir) => (await (await fetch(DEPOT + '/test')).json()).filter((p) => p[1].startsWith(dir + ':'));
const made = async (dir) => (await kept(dir)).filter((p) => p[0] !== 'change');
const once = async (dir) => { const codes = (await made(dir)).map((p) => p[3]); assert.equal(new Set(codes).size, codes.length, 'a parcel was made twice'); return codes; };
let last = 10000;
/** New orders, as from now. */
const fresh = async (n, more = {}) => { const all = Array.from({ length: n }, () => ({ id: ++last, code: `N-${last}`, town: 'Rome', created_at: iso(Date.now()), updated_at: iso(Date.now()), ...more })); await post(SHOP, { sales: all }); return all.map((s) => s.code); };
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (dir, words) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'shop', 'depot', dir], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 20000);
  c.stderr.on('data', (d) => { all += d; });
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
  let talk = await connect('link', [['How often', '1s'], ['Start it now', 'n']]);
  assert.match(talk, /Should those that are there already go too\?/);
  assert.match(talk, /What is in shop already stays there\. To send that later: bloodline history link/, talk);
  assert.deepEqual([contract('link').start.all, contract('link').to.batch], [false, undefined]);
  run('python', ['-B', 'main.py'], 'shop');
  let d = depot();
  // One order every two hours since the end of last year's April; every 500th is for a town that the depot doesn't know.
  const first = Date.UTC(2026, 0, 1), old = Array.from({ length: 3000 }, (_, i) => ({ id: i + 1, code: `O-${i + 1}`, town: i % 500 === 7 ? 'Nowhere' : 'Rome', created_at: iso(first + i * 7200000), updated_at: iso(first + i * 7200000) }));
  await until('the apps', async () => (await post(SHOP, { sales: old })) && (await post(DEPOT, {})));

  // The first look, cut twice.
  await post(SHOP, { slow: 0.12, pages: 0 });
  const pages = async () => (await post(SHOP, {})).pages;
  let b = bloodline('link');
  await until('ten pages', async () => (await pages()) >= 10);
  await stop(b);
  const news = await fresh(5);
  // One that the look hadn't reached yet, and which only changed.
  await post(SHOP, { sales: [{ id: 3, town: 'Milan', updated_at: iso(Date.now()) }], pages: 0 });
  b = bloodline('link');
  await until('ten more', async () => (await pages()) >= 10);
  // Told to stop, it would finish the look, but the system doesn't wait that long.
  await post(SHOP, { slow: 1 });
  b.kill('SIGTERM');
  await wait(1500);
  assert(b.exitCode === null && log.includes('stopping: '), log);
  await stop(b);
  assert(!log.includes('records were at'), log);
  await post(SHOP, { slow: 0.12 });
  news.push(...await fresh(3));
  b = bloodline('link');
  await until('the first look', () => log.includes('3000 records were at'));
  assert.match(log, /3000 records were at \S+ already and stay out.*\. 3 came since that look began, at 20\S+Z, and go/);
  await until('those that came meanwhile', async () => (await once('link')).length >= news.length);
  news.push(...await fresh(1));
  await until('one more', async () => (await once('link')).length === news.length);
  assert.deepEqual((await once('link')).sort(), [...news].sort());
  said('the first look at 3000 orders is killed halfway, then stopped halfway by a system that lost patience; the 8 orders that came meanwhile arrive, and no old one does');

  // A list that doesn't tell when its records were made.
  const copy = (dir, port, more = {}) => { cpSync(join(work, 'link'), join(work, dir), { recursive: true, filter: (f) => !/events\.db|running\.lock|versions|audit/.test(f) }); const c = contract(dir); writeFileSync(join(work, dir, 'contract.json'), JSON.stringify({ ...c, name: dir, scope: dir, port, ...more, to: { ...c.to, ...more.to } })); };
  await stop(b);
  copy('mute', 8797);
  await post(SHOP, { mute: true, pages: 0 });
  await post(DEPOT, { refuse: false });
  let m = bloodline('mute');
  await until('most of the pages', async () => (await pages()) >= 24);
  await stop(m);
  const hidden = await fresh(4);
  await post(SHOP, { slow: 0 });
  m = bloodline('mute');
  const told = await until('the first look', () => /mute: (\d+) records were at .*?\. (\d+) of them may have come while the list was first read, and nothing in them says for sure\. They stay out of depot, unless you say otherwise: bloodline history mute --unsure/.exec(log));
  assert(told[1] === '3013' && Number(told[2]) >= 500 && Number(told[2]) < 1000, told[0]);
  assert(asks('status', 'mute').text.includes(`${told[2]} of them may have come`));
  assert.deepEqual(await once('mute'), []);
  const maybe = asks('history', 'mute', '--unsure');
  assert(maybe.code === 1 && maybe.text.includes(`3013 records are at ${SHOP}/api/sales, and ${told[2]} of them would go to depot`), maybe.text);
  assert.equal(asks('history', 'mute', '--unsure', '--yes').code, 0);
  await until('them all', async () => (await once('mute')).length === Number(told[2]), 60000);
  assert.equal((await once('mute')).filter((c) => hidden.includes(c)).length, 4);
  await stop(m);
  await post(SHOP, { mute: false });
  await post(DEPOT, { refuse: true });
  said(`a list without times: it says that ${told[2]} of 3013 can't be told from new ones, also in status, and sends them after a yes`);

  // How many, what they become, and a yes.
  const part = asks('history', 'link', '--since', '2026-03-01', '--until', '2026-05-01');
  assert.match(part.text, new RegExp(`3013 records are at \\S+, and ${61 * 12} of them would go to depot: 9 came to Bloodline already, ${3004 - 61 * 12} aren't from that time, going by created_at`), part.text);
  assert.equal(part.code, 1);
  const shown = [...part.out.matchAll(/^\{[^}]*\}/gm)].map((x) => JSON.parse(x[0]));
  assert.deepEqual(shown.map((x) => x.town), ['Rome', 'Rome', 'Rome']);
  assert.match(part.text, /what depot has of these from elsewhere, it would have twice/);
  assert.match(asks('history', 'link', '--pause').text, /no old records are on their way/);
  said('history counts the orders of two months, shows what three of them become, and does nothing without a yes');

  // All of them, in lists, while new ones come in and everything is killed in turn.
  const sent = news.length + 4;
  news.push(...hidden);
  b = bloodline('link');
  await until('those too', async () => (await once('link')).length === sent);
  const file = join(work, 'link/contract.json'), c = contract('link');
  writeFileSync(file, JSON.stringify({ ...c, to: { ...c.to, batch: { url: DEPOT + '/parcels/bulk', items: 'parcels', most: 50, results: 'results' } } }));
  await until('the contract with lists', () => log.includes('link: contract.json changed'));
  await post(DEPOT, { slow: 0.4 });
  const yes = asks('history', 'link', '--yes');
  assert(yes.code === 0 && yes.text.includes('They go now, behind what is new') && yes.text.includes('3000 of them would go'), yes.text);
  await until('the first list', async () => (await kept('link')).some((p) => p[0] === 'list'));
  // Changed before its turn, it goes once, as it is now. The newest are at the top of the list, so the oldest go last.
  await post(SHOP, { sales: [{ id: 5, town: 'Turin', updated_at: iso(Date.now()) }] });
  for (let round = 0; round < 5; round++) {
    const some = await fresh(2);
    news.push(...some);
    await until('the new ones', async () => { const have = await once('link'); return some.every((x) => have.includes(x)); });
    assert((await once('link')).length < 2900, 'the old ones went first');
    if (round % 2 === 0) { await stop(b); b = bloodline('link'); continue; }
    // Not in the middle of a request: of one that stopped halfway there the guard says that a person has to look.
    asks('history', 'link', '--pause');
    await wait(900);
    await stop(d);
    asks('history', 'link', '--resume');
    await until('a list that nobody answers', () => log.split(/link: retry a list of \d+ in \d+ s \(no answer, try 1\)/).length > (round + 3) / 2);
    d = depot();
    await until('the depot', () => post(DEPOT, {}));
  }
  assert.equal(asks('history', 'link', '--pause').code, 0);
  await wait(1500);
  const held = (await once('link')).length;
  await stop(b);
  b = bloodline('link');
  news.push(...await fresh(1));
  await until('a new one meanwhile', async () => (await once('link')).includes(news.at(-1)));
  await wait(1000);
  assert.equal((await once('link')).length, held + 1);
  assert.match(asks('status', 'link').text, /history: \d+ of (about )?3000 old records delivered, .*waiting.*\. Paused: bloodline history link --resume/);
  assert.equal(asks('history', 'link', '--resume').code, 0);
  await post(DEPOT, { slow: 0, answers: [503, 503, 429] });
  await until('the end', () => log.includes('link: the old records are done: 2994 delivered, 6 stopped'), 90000);
  const have = await made('link'), codes = await once('link');
  assert.deepEqual([...codes].sort(), [...news, ...old.filter((o) => o.town === 'Rome').map((o) => o.code)].sort());
  assert.deepEqual(Object.fromEntries(have.filter((p) => ['O-3', 'O-5'].includes(p[3])).map((p) => [p[3], p[4]])), { 'O-3': 'Milan', 'O-5': 'Turin' });
  assert.equal((await kept('link')).filter((p) => p[0] === 'change').length, 0);
  const lists = new Set(have.filter((p) => p[0] === 'list').map((p) => p[1]));
  assert(have.filter((p) => p[0] === 'list').length > 2000 && lists.size < 200, `${lists.size} lists`);
  assert.match(asks('status', 'link').text, /history: 2994 of 3000 old records delivered, 6 stopped\. That's all of them/);
  said(`3000 old orders go in ${lists.size} lists behind the new ones, through kills, a pause and answers that aren't clear: each arrives once, in its latest version, and the 6 that the depot refuses stop alone`);

  // A single one of a list: its log, its id, and another try.
  assert.match(asks('log', 'link', 'O-8').text + asks('log', 'link', '8').text, /stopped, try 1, .*the destination refused it/);
  await post(DEPOT, { refuse: false });
  assert.match(asks('retry', 'link').text, /6 failed events are pending again/);
  await until('those 6', async () => (await once('link')).length === codes.length + 6);
  const nine = have.find((p) => p[3] === 'O-9');
  await post(SHOP, { sales: [{ id: 9, town: 'Naples', updated_at: iso(Date.now()) }] });
  await until('its change', async () => (await kept('link')).some((p) => p[0] === 'change' && p[2] === nine[2] && p[4] === 'Naples'));
  assert.deepEqual(asks('history', 'link', '--yes').out.match(/and (\d+) of them would go to depot: (\d+) came/).slice(1), ['0', String(codes.length + 6)]);
  said('one that was refused in a list goes again by itself, a later change finds the parcel that came with a list, and a second time nothing is left to send');

  // The day's records in lists, for whoever wants that.
  writeFileSync(file, JSON.stringify({ ...contract('link'), to: { ...contract('link').to, batch: { ...contract('link').to.batch, most: 40, wait: '1s' } } }));
  await until('that contract', () => log.split('link: contract.json changed').length === 3);
  const many = await fresh(100);
  await until('a hundred at once', async () => { const have = await once('link'); return many.every((x) => have.includes(x)); });
  const keys = new Set((await made('link')).filter((p) => many.includes(p[3])).map((p) => p[1]));
  assert(keys.size <= 6, `${keys.size} requests`);
  said(`with "wait" the day's orders go in lists too: 100 in ${keys.size} requests`);
  await stop(b);

  // Called off, and another part of them later.
  await post(DEPOT, { slow: 0.02 });
  copy('part', 8798, { to: { batch: undefined }, start: { ...contract('link').start, all: true } });
  let p = bloodline('part');
  await until('some of them', async () => (await once('part')).length > 100);
  const off = asks('history', 'part', '--cancel');
  assert.match(off.text, /called off: .*what was delivered stays there/, off.text);
  await until('quiet', async () => { const n = (await once('part')).length; await wait(700); return n === (await once('part')).length; });
  const some = await once('part');
  assert(some.length < 2500, `${some.length}`);
  assert.match(asks('status', 'part').text, /history: \d+ old records delivered\. The rest was called off/);
  await stop(p);
  // From here on it can be used from elsewhere too, by two people: `look` may only see how it is, and `run` may send.
  process.env.BLOODLINE_HOME = join(work, 'home');
  const tokens = Object.fromEntries(['look', 'run'].map((role) => [role, asks('people', 'add', 'who-' + role, role).out.trim().split('\n').at(-1)]));
  p = run(exe, ['run', 'part', '--control', '8799'], '.');
  const from = (role, input, ...args) => { const r = spawnSync(exe, [...args, '--at', 'http://127.0.0.1:8799'], { cwd: work, encoding: 'utf8', input, env: { ...process.env, BLOODLINE_TOKEN: tokens[role] } }); return { code: r.status, text: r.stdout + r.stderr }; };
  const trail = () => readFileSync(join(work, 'part/audit/trail.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.what === 'history').map((l) => [l.who.replace(/^(?!who-).*/, ''), l.how, l.about]);
  const after = await fresh(1);
  await until('a new one', async () => (await once('part')).includes(after[0]));
  await wait(1200);
  assert.equal((await once('part')).length, some.length + 1);
  const january = old.filter((o) => o.created_at < '2026-01-15').map((o) => o.code), left = january.filter((x) => !some.includes(x));
  // The three examples are records, so `look` gets nothing of them, whatever it asks.
  for (const args of [['history', 'part'], ['history', 'part', '--until', '2026-01-15', '--yes'], ['history', 'part', '--cancel'], ['status', 'part'], ['health', 'part'], ['audit', 'part']]) {
    const r = from('look', 'y\n', ...args);
    assert(!/Rome|O-\d/.test(r.text) && (args[0] !== 'history' || r.code === 1 && r.text.includes('history needs the role run')), r.text);
  }
  const before = trail().length, no = from('run', 'n\n', 'history', 'part', '--until', '2026-01-15');
  assert(no.code === 1 && no.text.includes(` ${left.length} of them would go`) && no.text.split('"Rome"').length === 4 && no.text.includes('Nothing was changed'), no.text);
  // What was typed in the wrong place isn't kept.
  from('run', 'n\n', 'history', 'part', '--until', '2026-01-15', '--by', 'S3cr3tMark');
  assert.equal(trail().length, before);
  const sure = from('run', 'y\n', 'history', 'part', '--until', '2026-01-15');
  assert(sure.code === 0 && sure.text.includes('They go now, behind what is new'), sure.text);
  await until('January', async () => { const have = await once('part'); return january.every((x) => have.includes(x)); });
  await until('that it says so', () => log.includes(`part: the old records are done: ${left.length} delivered, 0 stopped`));
  assert.equal((await once('part')).length, some.length + 1 + left.length);
  assert.match(from('run', '', 'status', 'part').text, new RegExp(`${left.length} of ${left.length} old records delivered`));
  assert.deepEqual(trail().map((l) => l[2]), ['--cancel', '--until 2026-01-15']);
  assert.deepEqual(trail()[1].slice(0, 2), ['who-run', 'control']);
  assert(!readFileSync(join(work, 'part/audit/trail.jsonl'), 'utf8').includes('S3cr3tMark'));
  await stop(p);
  said(`with all that is there wanted from the start, calling it off after ${some.length} leaves the rest out for good, also after a restart, until a part of it is asked for`);
  said('from elsewhere the role run gets the count, the examples and the yes, look gets none of it, and the trail says who called off and who sent');

  // Rows of files and of a table that were there before.
  mkdirSync(join(work, 'in'));
  const csv = (name, from, n) => writeFileSync(join(work, 'in', name), 'Code;Town\n' + Array.from({ length: n }, (_, i) => `F-${from + i};Rome\n`).join(''));
  csv('one.csv', 1, 300);
  csv('two.csv', 301, 100);
  csv('two again.csv', 301, 100);
  const table = new DatabaseSync(join(work, 'rows.db'));
  table.exec('create table sales(code text primary key, town text not null, created_at text not null); begin');
  for (let i = 1; i <= 1200; i++) table.prepare('insert into sales values (?, ?, ?)').run(`T-${i}`, 'Rome', iso(first + i * 3600000));
  table.exec('commit');
  const plainly = (dir, port, app, start) => {
    mkdirSync(join(work, dir));
    writeFileSync(join(work, dir, 'contract.json'), JSON.stringify({ format: 1, name: dir, scope: dir, port, from: { app, type: 'Rows' }, to: { app: 'depot', type: 'ParcelIn', method: 'POST', url: DEPOT + '/parcels' }, start: { by: 'poll', every: '1s', ...start },
      fields: [['code', dir === 'files' ? 'Code' : 'code'], ['town', dir === 'files' ? 'Town' : 'town']].map(([to, from]) => ({ to, status: 'ok', required: true, kind: 'text', from: [from], steps: [] })) }));
  };
  await post(DEPOT, { slow: 0 });
  plainly('files', 8795, `csv:${work}/in/*.csv`, { url: `csv:${work}/in/*.csv?separator=semicolon`, key: 'Code' });
  plainly('rows', 8796, `sqlite:${work}/rows.db`, { url: `sqlite:${work}/rows.db/sales?by=created_at&id=code`, key: 'code', since: 'after=created_at', pages: 'cursor cursor' });
  let f = bloodline('files'), t = bloodline('rows');
  await until('both first looks', () => /files: \d+ records were in /.test(log) && /rows: 1200 records were at sqlite:/.test(log));
  const inFiles = asks('history', 'files', '--yes'), inRows = asks('history', 'rows', '--since', '2026-01-10', '--until', '2026-01-20', '--yes');
  assert.match(inFiles.text, /400 records are in \S+\/in\/\*\.csv, and 400 of them would go to depot\./, inFiles.text);
  assert.match(inRows.text, /1200 records are at sqlite:\S+\/rows\.db\/sales, and 240 of them would go to depot: 960 aren't from that time, going by created_at/, inRows.text);
  await until('some of both', async () => (await made('files')).length > 20 && (await made('rows')).length > 20);
  await Promise.all([stop(f), stop(t)]);
  csv('three.csv', 900, 2);
  table.prepare('insert into sales values (?, ?, ?)').run('T-new', 'Rome', iso(Date.now()));
  table.close();
  f = bloodline('files');
  t = bloodline('rows');
  await until('all of them', () => /files: the old records are done: 400 delivered, 0 stopped/.test(log) && /rows: the old records are done: 240 delivered, 0 stopped/.test(log));
  await until('what is new', async () => (await once('files')).length === 402 && (await once('rows')).length === 241);
  await Promise.all([stop(f), stop(t)]);
  said('400 old rows of three files, one of them a copy, and 240 of a table with 1200, with a kill in between: each arrives once, and what is new too');

  // The same question in `connect`, with the apps there.
  talk = await connect('again', [['How often', '1s'], ['Should those that are there already go too', 'y'], ['Start it now', 'n']]);
  assert.match(talk, /\d+ records are at \S+, and (\d+) of them would go to depot\.\nThe first 3 become:\n\{/, talk);
  assert.match(talk, /Send these \d+, after whatever is new\? \[Y\/n\]/);
  assert.match(talk, /depot also takes many at once, at POST \/parcels\/bulk  \(main\.py:\d+\), and tells what became of each\./, talk);
  assert.deepEqual([contract('again').start.all, contract('again').to.batch], [true, { url: DEPOT + '/parcels/bulk', items: 'parcels', most: 100, wait: '', results: 'results' }]);
  const plain = contract('again');
  mkdirSync(join(work, 'sender'));
  writeFileSync(join(work, 'sender/contract.json'), JSON.stringify({ ...plain, name: 'sender', start: undefined }));
  assert.match(asks('history', 'sender').text, /What is in shop already stays there: its code only hands over what it saves from now on\. For the rest Bloodline lacks a list to read/);
  said('connect counts them, shows three and offers the endpoint for many; where the shop only sends, one line says what is missing');
} finally {
  await Promise.all([...running].map((c) => stop(c)));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
