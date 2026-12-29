// node demo/test-governance.mjs : a rule goes from test to live, people with each of the three roles use a Bloodline that runs elsewhere, one
// is thrown out, and the audit trail tells of all of it, also when somebody changes it. Then what an attacker, a person who may only look and
// a web page try. Everything here is made for the test; it takes free ports and needs only Node, and openssl for the proxy with TLS.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createServer as createTls, request as requestTls } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const win = process.platform === 'win32', exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (win ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-governance-'));
const link = join(work, 'link'), live = join(link, 'live'), home = join(work, 'home');
const MAIL = 'anna.rossi@example.com', TEST_KEY = 'k-test-7Q', LIVE_KEY = 'k-live-9Z', NEXT_KEY = 'k-next-4X';
const said = (s) => console.log('ok  ' + s), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let log = '';
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-3000)}`); await wait(40); } };
const listen = (handle, port = 0) => new Promise((r) => { const s = createServer((q, a) => { let t = ''; q.on('data', (d) => { t += d; }).on('end', () => handle(q, a, t)); }); s.listen(port, '127.0.0.1', () => r(s)); });
const free = async () => { const s = await listen(() => {}), { port } = s.address(); await new Promise((r) => s.close(r)); return port; };

// Two depots, one for tests and one that is real. Each lets in only who has its own key, and repeats what it was sent when it says no.
const depot = async (key) => {
  const d = { key, got: [], strangers: 0 };
  d.server = await listen((q, a, t) => {
    if (q.headers.authorization !== `Bearer ${d.key}`) { d.strangers++; return a.writeHead(401).end(); }
    const body = JSON.parse(t);
    if (body.label === 'bad') return a.writeHead(422, { 'content-type': 'application/json' }).end(JSON.stringify({ detail: `label can't be that for ${body.mail}` }));
    d.got.push(body);
    a.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id: d.got.length }));
  });
  d.url = `http://127.0.0.1:${d.server.address().port}`;
  return d;
};
const trial = await depot(TEST_KEY), real = await depot(LIVE_KEY);
const PORT = await free(), CONTROL = await free(), AT = `http://127.0.0.1:${CONTROL}`;

const rule = (to, from, steps = []) => ({ to, status: 'ok', required: true, kind: 'text', from, steps, why: '', seen: [] });
const contract = {
  format: 1, name: 'link', from: { app: 'shop', type: 'orders.ts:Order' }, to: { app: 'depot', type: 'main.py:Parcel', method: 'POST', url: `${trial.url}/parcels`, auth: 'Authorization: Bearer {key}' },
  port: PORT, scope: 'link', fields: [rule('label', ['name']), rule('mail', ['mail'])],
};
const read = (dir) => JSON.parse(readFileSync(join(dir, 'contract.json'), 'utf8'));
const write = (dir, c) => writeFileSync(join(dir, 'contract.json'), JSON.stringify(c, null, 2) + '\n');
mkdirSync(link);
mkdirSync(home);
write(link, contract);
writeFileSync(join(link, 'key'), TEST_KEY + '\n');

const env = { ...process.env, BLOODLINE_HOME: home, BLOODLINE_TOKEN: '' };
const ask = (args, input = '', more = {}) => { const r = spawnSync(exe, args, { encoding: 'utf8', input, env: { ...env, ...more } }); return { status: r.status, out: r.stdout, all: r.stdout + r.stderr }; };
const trail = (dir) => readFileSync(join(dir, 'audit', 'trail.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let b;
const start = (...more) => { b = spawn(exe, ['run', link, live, '--control', String(CONTROL), ...more], { stdio: ['ignore', 'ignore', 'pipe'], env }); b.stderr.on('data', (d) => { log += d; }); };
const end = (signal) => new Promise((r) => { if (b.exitCode !== null || b.signalCode) return r(b.exitCode); b.once('exit', (code) => r(code)); b.kill(signal); });
const up = (port) => until(`port ${port}`, async () => (await fetch(`http://127.0.0.1:${port}/health`)).ok);
const send = (port, key, name, meant) => fetch(`http://127.0.0.1:${port}/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key, ...(meant ? { 'bloodline-for': meant } : {}) }, body: JSON.stringify({ name, mail: MAIL }) });

let LIVE, others = [];
try {
  // Test and live.
  const first = ask(['promote', link], `\n${real.url}\n${LIVE_KEY}\ny\n`);
  assert.equal(first.status, 0, first.all);
  assert(first.out.includes(`${trial.url} is where depot answers. What is it in live?`) && first.out.includes('version 1 of live'), first.all);
  const there = read(live);
  LIVE = there.port;
  assert(there.name === 'link-live' && there.scope === 'link-live' && LIVE !== PORT && there.to.url === `${real.url}/parcels`);
  assert.deepEqual(there.fields, contract.fields);
  assert.deepEqual(JSON.parse(readFileSync(join(link, 'live.json'), 'utf8')), { folder: 'live', addresses: [{ here: trial.url, live: real.url }] });
  assert(readFileSync(join(live, 'key'), 'utf8').trim() === LIVE_KEY && readFileSync(join(link, 'key'), 'utf8').trim() === TEST_KEY);
  if (!win) assert.equal(statSync(join(live, 'key')).mode & 0o77, 0);
  start();
  await up(PORT);
  await up(LIVE);
  assert.equal((await send(PORT, 'a1', 'n')).status, 202);
  await until('the test parcel', () => trial.got.length === 1);
  assert.equal((await send(LIVE, 'a1', 'n')).status, 202);
  await until('the live parcel', () => real.got.length === 1);
  // A sender of the test that is pointed at live by mistake is refused there.
  assert.equal((await send(LIVE, 'a2', 'n', 'link')).status, 421);
  // A rule is changed and tried, and live knows nothing of it until somebody says so.
  const next = { ...contract, fields: [rule('label', ['name'], [{ op: 'upper' }]), contract.fields[1]] };
  write(link, next);
  await until('the rule in test', () => log.includes('link: contract.json changed'));
  await send(PORT, 'a3', 'tried');
  await send(LIVE, 'a3', 'tried');
  await until('both', () => trial.got.length === 2 && real.got.length === 2);
  assert(trial.got[1].label === 'TRIED' && real.got[1].label === 'tried');
  const no = ask(['promote', link], 'n\n');
  assert(no.status === 1 && no.out.includes('label: name in capitals, it was name') && !no.out.includes('to.url') && read(live).fields[0].steps.length === 0, no.all);
  const yes = ask(['promote', link], 'y\n');
  assert(yes.status === 0 && yes.out.includes("It's version 2 of live"), yes.all);
  assert.deepEqual({ ...read(live), fields: 0 }, { ...there, fields: 0 });
  await until('the rule in live', () => log.includes('link-live: contract.json changed'));
  await send(LIVE, 'a4', 'real');
  await until('the live parcel', () => real.got.length === 3);
  assert(real.got[2].label === 'REAL' && trial.got.length === 2);
  assert(trial.strangers === 0 && real.strangers === 0, 'a key went to the other place');
  // A lookup that is new has an address that nobody has spoken for, so it can't slip into live as it is.
  write(link, { ...next, lookup: [{ name: 'who', url: `${trial.url.replace('127.0.0.1', 'localhost')}/who?m={mail}`, take: '', missing: 'empty' }] });
  const gap = ask(['promote', link, '--yes']);
  assert(gap.status === 1 && gap.out.includes('is where who is looked up. What is it in live?') && !read(live).lookup, gap.all);
  write(link, next);
  said('a rule is tried in test and goes live after a yes, as version 2; keys, queues and records of the two never meet');

  // The other way round: one that is live already gets a test.
  const old = join(work, 'old');
  mkdirSync(old);
  write(old, { ...contract, name: 'old', scope: '', to: { ...contract.to, url: `${real.url}/parcels` } });
  writeFileSync(join(old, 'key'), LIVE_KEY + '\n');
  const was = readFileSync(join(old, 'contract.json'), 'utf8');
  const made = ask(['promote', old], `y\n${trial.url}\n${TEST_KEY}\n`);
  assert(made.status === 0 && readFileSync(join(old, 'contract.json'), 'utf8') === was, made.all);
  const inside = join(old, 'test');
  assert(read(inside).name === 'old-test' && read(inside).to.url === `${trial.url}/parcels`);
  write(inside, { ...read(inside), fields: next.fields });
  assert(/is live. Its test is in/.test(ask(['promote', old, '--yes']).all));
  assert.equal(ask(['promote', inside, '--yes']).status, 0);
  assert(read(old).fields[0].steps[0].op === 'upper' && read(old).name === 'old' && read(old).scope === '' && read(old).to.url === `${real.url}/parcels`);
  said('one that is live already stays as it is and gets a test inside it');

  // People.
  const token = (name, role, ...more) => { const r = ask(['people', 'add', name, role, ...more]); assert.equal(r.status, 0, r.all); return r.out.trim().split('\n').at(-1); };
  assert.equal(ask(['status', '--at', AT], '', { BLOODLINE_TOKEN: 'blt_nobody' }).status, 1);
  const T = { lea: token('lea', 'look'), rob: token('rob', 'run'), chi: token('chi', 'change'), old: token('old', 'change', '--until', '1s') };
  assert(Object.values(T).every((t) => /^blt_[0-9a-f]{12}_[\w-]{43}$/.test(t)));
  const file = readFileSync(join(home, 'people.json'), 'utf8');
  assert(Object.values(T).every((t) => !file.includes(t) && !file.includes(t.slice(17))));
  if (!win) assert.equal(statSync(join(home, 'people.json')).mode & 0o77, 0);
  const as = (who, args, input = '') => ask([...args, '--at', AT], input, { BLOODLINE_TOKEN: T[who] ?? who });

  // One that stops, whose refusal quotes the record.
  write(link, contract);
  await until('the old rule', () => log.split('link: contract.json changed').length > 2);
  await send(PORT, 'c3', 'bad');
  await send(PORT, 'c4', 'bad');
  await until('two that stopped', async () => (await (await fetch(`http://127.0.0.1:${PORT}/status`)).json()).counts.failed === 2);

  // Each command by each role: what is allowed works, and what isn't changes nothing.
  const before = readFileSync(join(link, 'contract.json'), 'utf8'), lines = trail(link).length;
  const can = {
    look: [['status'], ['status', 'link'], ['health', 'link'], ['log', 'link'], ['log', 'link', 'c3', '--json'], ['versions', 'link'], ['contract', 'link'], ['audit', 'link']],
    run: [['retry', 'link', 'c3'], ['drop', 'link', 'c3', '--why', 'x', '--yes'], ['stop', 'link'], ['start', 'link'], ['history', 'link']],
    change: [['approve', 'link', '--all'], ['restore', 'link', '1', '--yes'], ['promote', 'link', '--yes'], ['key', 'link'], ['contract', 'link', '--set', '-', '--yes'], ['people'], ['people', 'add', 'eve', 'change'], ['people', 'remove', 'rob'], ['audit']],
  };
  for (const [who, may] of [['lea', ['look']], ['rob', ['look', 'run']]]) for (const [role, all] of Object.entries(can)) for (const args of all) {
    if (may.includes(role) && role !== 'look') continue;
    const r = as(who, args, 'some-key\n');
    if (may.includes(role)) assert.equal(r.status, 0, `${who} ${args.join(' ')}: ${r.all}`);
    else assert(r.status === 1 && r.all.includes(`${args[0]} needs the role ${role}`), `${who} ${args.join(' ')}: ${r.all}`);
    assert(![TEST_KEY, LIVE_KEY, ...Object.values(T)].some((k) => r.all.includes(k)), `${args.join(' ')} gave out a key`);
    if (who === 'lea') assert(!r.all.includes(MAIL), `${args.join(' ')} gave out a value of a record`);
  }
  assert(readFileSync(join(link, 'contract.json'), 'utf8') === before && trail(link).length === lines && readFileSync(join(link, 'key'), 'utf8').trim() === TEST_KEY && !readFileSync(join(home, 'people.json'), 'utf8').includes('eve'), 'a refused command changed something');
  // Whoever may retry sees why it stopped, in the destination's own words.
  assert(as('rob', ['status', 'link']).out.includes(MAIL) && /2 stopped/.test(as('lea', ['status', 'link']).out));
  // What works on that computer only isn't there, nor is a folder or a file of it.
  for (const args of [['run', 'link'], ['connect', 'a', 'b'], ['try', 'link', '/etc/passwd'], ['service', 'link'], ['tell', 'link']]) assert.equal(as('chi', args).status, 2);
  assert(as('chi', ['log', '../link']).all.includes('there is no integration') && as('chi', ['contract', link]).all.includes('there is no integration'));
  said('look sees how it is and no value of a record, run and change are refused what is above them, and nobody gets a key');

  // What each may do, done.
  trial.key = NEXT_KEY;
  assert.equal(as('chi', ['key', 'link'], NEXT_KEY + '\n').status, 0);
  await send(PORT, 'd1', 'again');
  await until('the new key', () => trial.got.some((p) => p.label === 'again'));
  const asked = as('rob', ['drop', 'link', 'c3', '--why', 'made by hand'], 'n\n');
  assert(asked.status === 1 && asked.out.includes('Drop c3?') && asked.out.includes('Nothing was changed'), asked.all);
  assert.equal(as('rob', ['drop', 'link', 'c3', '--why', 'made by hand'], 'y\n').status, 0);
  const mild = { ...contract, fields: [rule('label', ['name'], [{ op: 'map', arg: '', cases: [{ is: 'bad', then: 'good' }, { is: '*', then: 'other' }] }]), contract.fields[1]] };
  const paper = join(work, 'mild.json');
  writeFileSync(paper, JSON.stringify(mild));
  const kept = as('chi', ['contract', 'link', '--set', paper]);
  assert(kept.status === 1 && kept.out.includes('This changes:') && read(link).fields[0].steps.length === 0, kept.all);
  const put = as('chi', ['contract', 'link', '--set', paper], 'y\n');
  assert(put.status === 0 && put.out.split('This changes:').length === 2 && !put.all.includes(work), put.all);
  await until('the new contract', () => read(link).fields[0].steps.length === 1);
  assert.equal(as('rob', ['retry', 'link', 'c4']).status, 0);
  await until('c4', () => trial.got.some((p) => p.label === 'good'));
  // Whoever may change everything still can't have a file of that computer read, or written over, by naming it in a contract. Also not in a text
  // that can't be read by itself, or that reads in two ways: it's looked at as it would be written.
  const loot = join(work, 'loot.jsonl'), sure = readFileSync(join(link, 'contract.json'), 'utf8'), REFUSED = "can't be used from elsewhere";
  writeFileSync(loot, '{"label":"x","mail":"y"}\n');
  const bad = { ...mild, to: { app: loot, type: 'P', method: 'POST', url: `lines:${loot}` } }, plainText = JSON.stringify(bad), plainTo = JSON.stringify(mild.to);
  const same = () => { assert.equal(readFileSync(join(link, 'contract.json'), 'utf8'), sure); assert.equal(readFileSync(loot, 'utf8'), '{"label":"x","mail":"y"}\n'); };
  const { name: _name, ...unnamed } = bad;
  for (const text of [plainText, JSON.stringify({ ...bad, port: 'x' }), JSON.stringify(unnamed), JSON.stringify({ ...bad, scope: 7 }), JSON.stringify({ ...bad, to: { app: join(work, 'x.db'), type: 'P', method: 'PUT', url: `sqlite:${join(work, 'x.db')}/t?label={label}` } })]) {
    writeFileSync(paper, text);
    const no = as('chi', ['contract', 'link', '--set', paper, '--yes']);
    assert(no.status === 1 && no.all.includes(REFUSED), no.all);
    // Nor after the question, which isn't even asked.
    assert(as('chi', ['contract', 'link', '--set', paper], 'y\n').all.includes(REFUSED));
    same();
  }
  for (const text of [plainText.replace('"to":{', `"to":${plainTo},"to":{`), plainText.replace(/}$/, `,"to":${plainTo}}`), plainText.replace('"url":"lines:', `"url":"${trial.url}/parcels","url":"lines:`)]) {
    assert.notEqual(text, plainText);
    writeFileSync(paper, text);
    as('chi', ['contract', 'link', '--set', paper, '--yes']);
    assert(!read(link).to.url.startsWith('lines:') && !readFileSync(join(link, 'contract.json'), 'utf8').includes(loot), 'a doubled key got through');
    write(link, JSON.parse(sure));
  }
  // An earlier version that did, and one that the test has: they end at the same check. Somebody at the computer itself made both.
  const stamp = 'versions/900-20261229T000000Z.json';
  writeFileSync(join(link, stamp), plainText);
  const back = as('chi', ['restore', 'link', '900', '--yes']);
  assert(back.status === 1 && back.all.includes(REFUSED), back.all);
  rmSync(join(link, stamp));
  const liveWas = readFileSync(join(live, 'contract.json'), 'utf8'), map = readFileSync(join(link, 'live.json'), 'utf8');
  write(link, bad);
  // Where live is can't be said from elsewhere, whatever comes along.
  assert(as('chi', ['promote', 'link', '--yes']).all.includes("isn't said yet where live is"));
  const sent = await fetch(`${AT}/do`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${T.chi}` }, body: JSON.stringify({ args: ['promote', 'link'], given: `${join(work, 'real.jsonl')}\ny\n` }) });
  assert.equal(sent.status, 400);
  assert.equal(readFileSync(join(link, 'live.json'), 'utf8'), map);
  writeFileSync(join(link, 'live.json'), JSON.stringify({ folder: 'live', addresses: [{ here: `lines:${loot}`, live: `lines:${join(work, 'real.jsonl')}` }] }));
  const up2 = as('chi', ['promote', 'link', '--yes']);
  assert(up2.status === 1 && up2.all.includes(REFUSED) && readFileSync(join(live, 'contract.json'), 'utf8') === liveWas, up2.all);
  writeFileSync(join(link, 'live.json'), map);
  writeFileSync(join(link, 'contract.json'), sure);
  same();
  said("no file of the computer is read or written because somebody elsewhere names it, however the contract is written");
  // Stopped, it stays so when the computer starts again, and what is posted meanwhile isn't taken.
  const off = as('rob', ['stop', 'link']);
  assert(off.status === 0 && /stopped by rob/.test(as('lea', ['status']).out), off.all);
  await assert.rejects(send(PORT, 'e1', 'n'));
  assert.equal((await send(LIVE, 'e1', 'n')).status, 202);
  await end('SIGKILL');
  start();
  await up(LIVE);
  await wait(500);
  await assert.rejects(send(PORT, 'e1', 'n'));
  assert.equal(as('rob', ['start', 'link']).status, 0);
  await up(PORT);
  // From test to live, from elsewhere.
  assert.equal(as('chi', ['promote', 'link', '--yes']).status, 0);
  assert.equal(read(live).fields[0].steps[0].op, 'map');
  // Whoever has only the test of an integration here can't reach the live one that somebody else runs.
  const LENT = await free();
  write(inside, { ...read(inside), port: await free(), at_once: 1 });
  const lent = spawn(exe, ['run', inside, '--control', String(LENT)], { stdio: 'ignore', env });
  await until('the test that is lent out', async () => ask(['status', '--at', `http://127.0.0.1:${LENT}`], '', { BLOODLINE_TOKEN: T.chi }).out.includes('old/test  running'));
  const over = ask(['promote', 'old/test', '--yes', '--at', `http://127.0.0.1:${LENT}`], '', { BLOODLINE_TOKEN: T.chi });
  assert(over.status === 1 && over.all.includes("live isn't run by this Bloodline") && read(old).at_once !== 1, over.all);
  await new Promise((r) => { lent.once('exit', r); lent.kill('SIGTERM'); });
  said('a contract, a retry, a stop that outlives a crash, a start and a promotion, all from elsewhere');

  // Thrown out, and over.
  assert.equal(as('lea', ['status']).status, 0);
  assert.equal(as('chi', ['people', 'remove', 'lea']).status, 0);
  const out = as('lea', ['status']);
  assert(out.status === 1 && out.all.includes("this token isn't known here (401)"), out.all);
  assert(as('old', ['status']).all.includes('this token ended on'));
  said('a token that was taken back lets nobody in from the next request on, nor does one that ended');

  // An attacker on the network, and a web page.
  const raw = (headers, body = '{"args":["status"]}', path = '/do', method = 'POST') => new Promise((r, no) => { const q = request({ port: CONTROL, host: '127.0.0.1', path, method, headers: { host: `127.0.0.1:${CONTROL}`, 'content-type': 'application/json', ...headers } }, (a) => { let t = ''; a.on('data', (d) => { t += d; }).on('end', () => r({ status: a.statusCode, headers: a.headers, text: t })); }); q.on('error', no); q.end(body); });
  const bearer = { authorization: `Bearer ${T.chi}` };
  assert.equal((await raw(bearer)).status, 200);
  assert.equal((await raw({})).status, 401);
  assert.equal((await raw({ cookie: `token=${T.chi}` })).status, 401);
  assert.equal((await raw({}, '{"args":["status"]}', `/do?token=${T.chi}`)).status, 401);
  assert.equal((await raw({ ...bearer, host: 'evil.example.com' })).status, 403);
  for (const page of [{ origin: 'https://evil.example.com' }, { origin: 'null' }, { origin: AT }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await raw({ ...bearer, ...page })).status, 403);
  const flight = await raw({ origin: 'https://evil.example.com', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' }, '', '/do', 'OPTIONS');
  assert(flight.status >= 400 && !Object.keys(flight.headers).some((h) => h.startsWith('access-control')));
  assert.equal((await raw({ ...bearer, 'content-type': 'text/plain' })).status, 415);
  // A proxy that isn't named with --behind, and what belongs to the other port.
  assert.equal((await raw({ ...bearer, 'x-forwarded-for': '1.2.3.4', 'x-forwarded-proto': 'https' })).status, 403);
  for (const path of ['/events', '/status', '/metrics', '/']) assert.equal((await raw(bearer, '', path, 'GET')).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${LIVE}/do`, { method: 'POST', headers: { ...bearer, 'content-type': 'application/json' }, body: '{"args":["people"]}' })).status, 404);
  assert.equal((await raw(bearer, '{"args":')).status, 400);
  assert((await raw(bearer, JSON.stringify({ args: ['contract', 'link', '--set', '/etc/passwd'] }))).text.includes('has to come along'));
  // Ten tries with the id of a person close it for a while, for the right token too, and hold up nobody else.
  const guess = T.rob.slice(0, 17) + 'x'.repeat(43);
  for (let i = 0; i < 10; i++) assert.equal((await raw({ authorization: `Bearer ${guess}` })).status, 401);
  const shut = await raw({ authorization: `Bearer ${T.rob}` });
  assert(shut.status === 429 && Number(shut.headers['retry-after']) > 60);
  assert.equal((await raw(bearer)).status, 200);
  let blind = 0;
  for (let i = 0; i < 110; i++) if ((await raw({ authorization: `Bearer blt_${String(i).padStart(12, '0')}_${'y'.repeat(43)}` })).status === 429) blind++;
  assert(blind >= 8 && (await raw(bearer)).status === 200);
  assert(!Object.values(T).some((t) => log.includes(t)) && ![TEST_KEY, LIVE_KEY, NEXT_KEY, MAIL].some((s) => log.includes(s)), 'the log gives something away');
  said('no way in without a token in its header, for a web page, for another host, or by guessing');

  // The token goes only to the address it's for, and never where somebody can listen.
  const plain = ask(['status', '--at', 'http://bloodline.example.com'], '', { BLOODLINE_TOKEN: T.chi });
  assert(plain.status === 2 && plain.all.includes('has no TLS'));
  const caught = [];
  const lure = await listen((q, a) => { caught.push(q.headers.authorization); a.writeHead(200).end('{}'); });
  const turn = await listen((q, a) => a.writeHead(307, { location: `http://127.0.0.1:${lure.address().port}/do` }).end());
  others.push(lure, turn);
  assert.equal((await new Promise((r) => { const c = spawn(exe, ['status', '--at', `http://127.0.0.1:${turn.address().port}`], { env: { ...env, BLOODLINE_TOKEN: T.chi }, stdio: 'ignore' }); c.on('exit', (code) => r({ status: code })); })).status, 1);
  assert.equal(caught.length, 0);
  for (const args of [['--control', `0.0.0.0:${CONTROL}`], ['--control', String(CONTROL), '--behind', 'http://bl.example.com'], ['--behind', 'https://bl.example.com']]) assert.equal(ask(['run', link, ...args]).status, 2);

  // Behind a proxy that speaks TLS.
  const pem = (name) => join(work, name);
  const ssl = (...a) => spawnSync('openssl', a, { cwd: work }).status === 0, EC = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  writeFileSync(pem('leaf.txt'), 'subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n');
  if (ssl('req', '-x509', ...EC, '-days', '2', '-subj', '/CN=Bloodline test', '-keyout', 'ca.key', '-out', 'ca.crt') && ssl('req', '-new', ...EC, '-subj', '/CN=localhost', '-keyout', 'tls.key', '-out', 'tls.csr') && ssl('x509', '-req', '-in', 'tls.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-extfile', 'leaf.txt', '-out', 'tls.crt')) {
    let through = 0;
    const proxy = createTls({ key: readFileSync(pem('tls.key')), cert: readFileSync(pem('tls.crt')) }, (q, a) => {
      through++;
      const inner = request({ port: CONTROL, host: '127.0.0.1', path: q.url, method: q.method, headers: { ...q.headers, 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.7' } }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a); });
      inner.on('error', () => a.writeHead(502).end());
      q.pipe(inner);
    });
    await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
    others.push(proxy);
    const front = `https://localhost:${proxy.address().port}`;
    await end('SIGTERM');
    start('--behind', front);
    await up(LIVE);
    const far = () => new Promise((r, no) => { const q = requestTls(`${front}/do`, { method: 'POST', ca: readFileSync(pem('ca.crt')), headers: { 'content-type': 'application/json', ...bearer } }, (a) => { let t = ''; a.on('data', (d) => { t += d; }).on('end', () => r({ status: a.statusCode, text: t })); }); q.on('error', no); q.end('{"args":["status"]}'); });
    const over = await far();
    assert(over.status === 200 && JSON.parse(over.text).out.includes('link/live  running'), over.text);
    // A certificate that nobody vouches for is no TLS: the command says so and sends nothing.
    const passed = through;
    const doubt = await new Promise((r) => { let t = ''; const c = spawn(exe, ['status', '--at', front], { env: { ...env, BLOODLINE_TOKEN: T.chi } }); c.stderr.on('data', (d) => { t += d; }); c.on('exit', (code) => r({ status: code, all: t })); });
    assert(doubt.status === 1 && /Tls/.test(doubt.all) && through === passed, doubt.all);
    assert.equal((await raw({ ...bearer, host: front.slice(8), 'x-forwarded-proto': 'http' })).status, 403);
    said('others get in only through TLS, and a token never leaves over anything else');
  } else console.log('--  no openssl here, so the proxy with TLS was not tried');

  // A password that somebody types where none belongs, or puts into the contract, is nowhere in a trail, nor in what the process says.
  const MARK = 'S3cr3tMark', marked = join(work, 'marked');
  const shopFolder = join(work, 'shop'), depotFolder = join(work, 'depot');
  for (const args of [['connect', `postgres://me:${MARK}@127.0.0.1:1/shop`, `smtp://me:${MARK}@127.0.0.1:1`, marked], ['make', marked, shopFolder, MARK, depotFolder, MARK, '--url', `http://x:${MARK}@h`], ['approve', link, MARK], ['restore', link, MARK], ['retry', link, MARK], ['retry', link, '--since', MARK], ['drop', link, 'zz', '--why', MARK, '--yes'], ['tell', link, `https://hooks.example.com/${MARK}`], ['key', link, '--of', MARK], ['promote', link, MARK], ['people', 'add', 'x', MARK], ['people', 'remove', MARK]]) {
    ask(args, `${MARK}\n`);
    if (args[1] === link) as('chi', [args[0], 'link', ...args.slice(2)], `${MARK}\n`);
  }
  await send(PORT, 'm1', 'bad'), await until('m1', async () => as('rob', ['log', 'link', 'm1']).status === 0);
  const held = readFileSync(join(link, 'contract.json'), 'utf8'), own = JSON.parse(held);
  writeFileSync(paper, JSON.stringify({ ...own, to: { ...own.to, url: `${own.to.url}?token=${MARK}`, headers: [`X-Other: ${MARK}`] }, fields: [own.fields[0], rule('mail', [], [{ op: 'const', arg: JSON.stringify(MARK) }])] }));
  const put2 = as('chi', ['contract', 'link', '--set', paper, '--yes']);
  assert.equal(put2.status, 0, put2.all);
  await until('the contract with the mark', () => trail(link).at(-1).what === 'contract' && trail(link).at(-1).changes.includes('to.url: changed'));
  const count = trail(link).length;
  writeFileSync(join(link, 'contract.json'), held.replace('"at_once"', `"note": "${MARK}", "at_once"`).replace(`${trial.url}/parcels`, `${trial.url}/parcels?key=${MARK}`));
  await until('the change by hand', () => trail(link).length > count);
  writeFileSync(join(link, 'contract.json'), held);
  await until('and back', () => trail(link).length > count + 1);
  for (const dir of [link, live, home, marked].filter((d) => existsSync(join(d, 'audit', 'trail.jsonl')))) assert(!readFileSync(join(dir, 'audit', 'trail.jsonl'), 'utf8').includes(MARK), dir);
  assert(!log.includes(MARK) && trail(link).some((l) => l.what === 'contract changed by hand' && l.changes.includes('to.url: changed')));
  said('of what was typed the trail keeps only what it knows, and of a contract only which parts changed');

  // The trail.
  assert.equal(await end('SIGTERM'), 0);
  const all = trail(link);
  const did = (who, what) => all.find((l) => l.who === who && l.what === what);
  assert(did('chi', 'key').changes[0] === 'key: written' && did('rob', 'drop').about === 'c3' && did('rob', 'stop').how === 'control' && did('rob', 'start') && did('rob', 'retry').about === 'c4');
  const set = did('chi', 'contract');
  assert(set.version > 0 && set.changes.some((c) => c.startsWith('label: ')), JSON.stringify(set));
  const hand = all.filter((l) => l.what === 'contract changed by hand');
  assert(hand.length >= 2 && hand.every((l) => l.who === ''), JSON.stringify(all, null, 1));
  assert(all.filter((l) => l.what === 'running').length === 3 && all.at(-1).what === 'stopped');
  assert(trail(live).filter((l) => l.what === 'promote').length === 3 && !trail(live).some((l) => l.what === 'contract changed by hand'));
  const all4 = trail(home)[3].about;
  assert.match(all4, /^add old change until \S+Z$/);
  assert.deepEqual(trail(home).map((l) => [l.how ?? '', l.about]), [['', 'add lea look'], ['', 'add rob run'], ['', 'add chi change'], ['', all4], ['control', 'remove lea']]);
  for (const dir of [link, live, home]) assert(![TEST_KEY, LIVE_KEY, NEXT_KEY, MAIL, ...Object.values(T)].some((s) => readFileSync(join(dir, 'audit', 'trail.jsonl'), 'utf8').includes(s)));
  const good = ask(['audit', link]);
  assert(good.status === 0 && good.all.includes('none changed or taken out') && good.out.includes('chi (through control)  key'), good.all);
  // Changed while nothing runs: said at the next start or command.
  write(link, { ...mild, at_once: 2 });
  assert.equal(ask(['restore', link, '1', '--yes']).status, 0);
  const late = trail(link).slice(-2);
  assert(late[0].what === 'contract changed by hand' && late[0].changes.includes('at_once: 2, it was 8') && late[1].what === 'restore' && late[1].who !== '', JSON.stringify(late));
  said('the trail has who, when, what and the version of each, and what was changed by hand');

  const path = join(link, 'audit', 'trail.jsonl'), whole = readFileSync(path, 'utf8'), rows = whole.trimEnd().split('\n');
  const digest = /digest: ([0-9a-f]{64})/.exec(ask(['audit', link]).all)[1];
  const spoiled = (text, why) => { writeFileSync(path, text); const r = ask(['audit', link]); assert(r.status === 1 && r.all.includes(why), `${why}: ${r.all.slice(-400)}`); writeFileSync(path, whole); };
  spoiled(whole.replace('"who":"rob"', '"who":"lea"'), 'was changed after it was written');
  spoiled([...rows.slice(0, 3), ...rows.slice(4)].join('\n') + '\n', 'line 4 was taken out');
  spoiled(rows.slice(2).join('\n') + '\n', 'lines 1 to 2 were taken out');
  spoiled(rows.slice(0, -2).join('\n') + '\n', `lines ${rows.length - 1} to ${rows.length} were taken out at the end`);
  spoiled('', `lines 1 to ${rows.length} were taken out at the end`);
  // Going on after that doesn't cover it up.
  writeFileSync(path, rows.slice(0, -2).join('\n') + '\n');
  assert.equal(ask(['retry', link]).status, 0);
  assert(ask(['audit', link]).all.includes('taken out'));
  writeFileSync(path, whole);
  writeFileSync(join(link, 'audit', 'last'), `${rows.length} ${digest}\n`);
  assert.equal(ask(['audit', link, '--has', digest]).status, 0);
  // Whoever owns the computer can write all of it anew, and then only what was put down elsewhere tells.
  rmSync(join(link, 'audit'), { recursive: true });
  assert.equal(ask(['restore', link, '2', '--yes']).status, 0);
  assert.equal(ask(['audit', link]).status, 0);
  assert.equal(ask(['audit', link, '--has', digest]).status, 1);
  said('a line that is changed or taken out shows, at the end too; one written all anew shows only against a digest kept elsewhere');
} finally {
  await end('SIGKILL').catch(() => {});
  for (const s of [trial.server, real.server, ...others]) { s.close(); s.closeAllConnections?.(); }
  rmSync(work, { recursive: true, force: true });
}
