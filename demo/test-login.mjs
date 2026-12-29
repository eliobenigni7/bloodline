// node demo/test-login.mjs : connects a front desk to an office that lets nobody in without a name and a password, and tests that every
// record arrives once while tokens run out, are forgotten, the password changes and processes are killed, and that no password leaks.
// It needs FastAPI as the other demos do, uses port 8003 and one from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILES = {
  'desk/visitors.ts': `import { appendFileSync } from 'node:fs';
import { clean } from './names.ts';

export interface Visitor {
  id: string;
  fullName: string;
  email: string;
}

const visitors = { async save(v: Visitor): Promise<Visitor> { appendFileSync('visitors.jsonl', JSON.stringify(v) + '\\n'); return v; } };

export async function admit(dto: Visitor): Promise<Visitor> {
  const visitor = await visitors.save({ ...dto, fullName: clean(dto.fullName) });
  return visitor;
}

for (const line of process.argv.slice(2)) await admit(JSON.parse(line));
setInterval(() => {}, 1000);
`,
  'desk/names.ts': 'export const clean = (s: string) => s.trim();\n',
  'office/main.py': `import base64
import json
import os
import time
import urllib.parse

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

app = FastAPI()
STATE = "state.json"


class LoginIn(BaseModel):
    email: str
    password: str


class GuestIn(BaseModel):
    full_name: str
    email: str


def state() -> dict:
    return json.load(open(STATE)) if os.path.exists(STATE) else {"password": "caffè \\"1\\"", "lasts": 600, "epoch": 0, "logins": 0, "refused": 0, "guests": []}


def keep(s: dict) -> None:
    with open(STATE + ".new", "w") as out:
        json.dump(s, out)
    os.replace(STATE + ".new", STATE)


def token_for(email: str, password: str) -> str:
    s = state()
    s["logins"] += 1
    keep(s)
    if email != "desk@example.com" or password != s["password"]:
        # As careless as some apps are.
        raise HTTPException(401, f"{password} isn't the password of {email}")
    now = int(time.time()) + 90000
    claims = json.dumps({"iat": now, "exp": now + s["lasts"], "epoch": s["epoch"], "real": time.time() + s["lasts"]})
    return "e30." + base64.urlsafe_b64encode(claims.encode()).decode().rstrip("=") + ".sig"


@app.post("/api/auth/login")
async def sign_in(body: LoginIn) -> dict:
    return {"user": {"key": "not this one"}, "challengeToken": "nor this", "data": {"accessToken": token_for(body.email, body.password)}}


@app.post("/oauth/token")
async def form(request: Request) -> dict:
    said = dict(urllib.parse.parse_qsl((await request.body()).decode()))
    return {"access_token": token_for(said["username"], said["password"]), "token_type": "bearer"}


@app.post("/api/guests", status_code=201)
async def add_guest(guest: GuestIn, request: Request) -> dict:
    s = state()
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    part = (token.split(".") + ["", ""])[1]
    claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)) or "{}")
    if claims.get("epoch") != s["epoch"] or claims["real"] < time.time():
        s["refused"] += 1
        keep(s)
        raise HTTPException(401, "the token isn't good any more")
    s["guests"].append(guest.email)
    keep(s)
    return {"ok": True}


@app.post("/test")
async def change(request: Request) -> dict:
    s = {**state(), **await request.json()}
    keep(s)
    return s


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8003)
`,
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-login-'));
const OFFICE = 'http://127.0.0.1:8003', SECRET = 'caffè "1"', running = new Set();
let log = '';
const run = (cmd, args, cwd) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { if (cmd === exe) log += d; }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const office = () => run('python', ['-B', 'main.py'], 'office');
const until = async (what, test, ms = 25000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log}`); await new Promise((r) => setTimeout(r, 50)); } };
const change = async (now = {}) => (await fetch(OFFICE + '/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(now) })).json();
const contract = () => JSON.parse(readFileSync(join(work, 'link/contract.json'), 'utf8'));
const counts = async () => (await (await fetch(`http://127.0.0.1:${contract().port}/status`)).json()).counts;
const asks = (...args) => spawnSync(exe, args, { cwd: work, encoding: 'utf8' }).stdout;
const said = (s) => console.log('ok  ' + s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const guests = [];
const admit = (n) => run(process.execPath, ['--no-warnings', 'visitors.ts', ...Array.from({ length: n }, () => { const k = guests.length; guests.push(`g${k}@example.com`); return JSON.stringify({ id: `g${k}`, fullName: `Guest ${k}`, email: guests[k] }); })], 'desk');
const arrived = async () => { const have = (await change()).guests; assert.equal(new Set(have).size, have.length); return have.length === guests.length; };
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (words) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'desk', 'office', 'link'], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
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
  const talk = await connect([['become in office', 'guest'], ['want a key', 'login'], ['Who should it sign in as', 'desk@example.com'], ['shows as you type', 'wrong one'], ['Start it now', 'n']]);
  assert.match(talk, /office lets people in at POST \/api\/auth\/login, with email and password/);
  assert.match(talk, /^Done: every new Visitor of desk goes to office/m, talk);
  assert.deepEqual(contract().to.login, { url: OFFICE + '/api/auth/login', send: '{"email":"{user}","password":"{password}"}', token: '' });
  assert.equal(contract().to.auth, 'Authorization: Bearer {key}');
  if (process.platform !== 'win32') assert.equal(statSync(join(work, 'link/key')).mode & 0o777, 0o600);
  said('where to sign in is found in the code, and the name and the password are asked for once');

  let o = office();
  await until('the office', () => change());
  let b = run(exe, ['run', 'link'], '.');
  await until('bloodline', counts);
  admit(10);
  await until('10 refusals', async () => (await counts()).failed === 10);
  assert.equal((await change()).logins, 1);
  assert.match(asks('status', 'link'), /can't sign in at .*: the destination answered 401: \*\*\* isn't the password/);
  writeFileSync(join(work, 'link/key'), `desk@example.com\r\n${SECRET}\r\n`);
  asks('retry', 'link');
  await until('10 guests', arrived);
  assert.equal((await change()).logins, 2);
  said('a wrong password is tried once, not once for each of 10 records; with the right one in `key` they arrive, on one sign-in');

  await change({ epoch: 1 });
  admit(20);
  await until('20 more', arrived);
  assert.equal((await change()).logins, 3);
  said('the office forgets its tokens: 20 records at once, one new sign-in, none stopped');

  const { refused } = await change({ epoch: 2, lasts: 3 });
  admit(1);
  await until('a short token', arrived);
  for (let i = 0; i < 3; i++) { await wait(3200); admit(1); await until('the next', arrived); }
  const short = await change();
  assert.deepEqual([short.logins, short.refused], [7, refused + 1]);
  said('tokens of 3 seconds, from a computer whose clock is a day ahead: a new one each time before it is refused');

  await stop(o);
  admit(2);
  await until('2 wait', async () => (await counts()).pending === 2);
  await wait(3200);
  o = office();
  await until('both', arrived);
  assert.equal((await counts()).failed, 0);
  said('the office off: what waits arrives when it is back');

  const c = contract();
  c.to.login = { url: OFFICE + '/oauth/token', send: 'grant_type=password&username={user}&password={password}', token: 'access_token' };
  writeFileSync(join(work, 'link/contract.json'), JSON.stringify(c));
  await until('the new contract', () => log.includes('from now on the new one is used'));
  const before = (await change({ lasts: 600 })).logins;
  admit(1);
  await until('by a form', arrived);
  assert.equal((await change()).logins, before + 1);
  await stop(b);
  b = run(exe, ['run', 'link'], '.');
  admit(3);
  await until('after a restart', arrived);
  said('a form as OAuth wants it, taken from a changed contract, and Bloodline killed');

  await stop(b);
  const found = readdirSync(join(work, 'link'), { recursive: true }).filter((f) => f !== 'key' && statSync(join(work, 'link', f)).isFile()).filter((f) => { const t = readFileSync(join(work, 'link', f)); return ['wrong one', SECRET, 'caffè', 'e30.'].some((s) => t.includes(s)); });
  assert.deepEqual(found, []);
  assert(!['wrong one', 'caffè', 'e30.'].some((s) => log.includes(s)), log);
  said(`${guests.length} guests, each once; neither a password nor a token in the queue, the contract or the log`);
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
