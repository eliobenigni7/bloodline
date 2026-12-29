// node demo/test-operations.mjs : leaves an integration running and does to it what happens in a year: an outage, a refusal, a rule that was
// wrong and is put back under load, a stop in the middle of deliveries. Checks that nothing is lost, that a trouble makes one alert, and
// that neither the log nor an alert has anybody's data in it. Everything here is made for the test; it takes free ports and needs only Node.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const win = process.platform === 'win32', exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (win ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-operations-'));
const SECRET = 'anna.rossi@example.com', dir = join(work, 'link'), file = join(dir, 'contract.json');
const said = (s) => console.log('ok  ' + s), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let log = '';
const until = async (what, test, ms = 20000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log.slice(-3000)}`); await wait(40); } };
const listen = (handle, port = 0) => new Promise((r) => { const s = createServer((q, a) => { let t = ''; q.on('data', (d) => { t += d; }).on('end', () => handle(q, a, t)); }); s.listen(port, '127.0.0.1', () => r(s)); });
const free = async () => { const s = await listen(() => {}), { port } = s.address(); await new Promise((r) => s.close(r)); return port; };

// The destination: it knows a repeat by its key, as the guard that `connect` adds does, and counts what it was sent.
const made = new Map(), asked = [];
let open = 0, most = 0, slow = 0, refuse = false;
const shop = async (q, a, t) => {
  const key = q.headers['idempotency-key'], body = JSON.parse(t);
  open++; most = Math.max(most, open);
  await wait(slow);
  open--;
  asked.push({ key, body });
  if (refuse || body.label === 'bad') return a.writeHead(422, { 'content-type': 'application/json' }).end(JSON.stringify({ detail: `label can't be that for ${body.mail}` }));
  if (!made.has(key)) made.set(key, body);
  a.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ id: key }));
};
const alerts = [];
const PATH_SECRET = '/hook/T0P5ECRET';
let hookDown = false;
const hook = await listen((q, a, t) => { if (hookDown) return a.writeHead(500).end(); if (q.url === PATH_SECRET) alerts.push(JSON.parse(t)); a.writeHead(200).end('ok'); });

const PORT = await free(), TO = await free(), BL = `http://127.0.0.1:${PORT}`;
const rule = (to, from, steps = []) => ({ to, status: 'ok', required: true, kind: 'text', from, steps, why: '', seen: [] });
const contract = {
  format: 1, name: 'link', from: { app: 'shop', type: 'orders.ts:Order' }, to: { app: 'depot', type: 'main.py:Parcel', method: 'POST', url: `http://127.0.0.1:${TO}/parcels` }, port: PORT, scope: 'link',
  tell: [{ form: 'json', file: 'tell', down: '2s', quiet: '' }], fields: [rule('label', ['name']), rule('mail', ['mail'])],
};
const write = (c) => writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
mkdirSync(dir);
write(contract);
writeFileSync(join(dir, 'tell'), `http://127.0.0.1:${hook.address().port}${PATH_SECRET}\n`);

let b;
const start = () => { b = spawn(exe, ['run', dir], { stdio: ['ignore', 'ignore', 'pipe'] }); b.stderr.on('data', (d) => { log += d; }); return until('Bloodline', async () => (await fetch(BL + '/health')).ok); };
const end = (signal) => new Promise((r) => { if (b.exitCode !== null || b.signalCode) return r(b.exitCode); b.once('exit', (code) => r(code)); b.kill(signal); });
const ask = (...a) => { const r = spawnSync(exe, a, { encoding: 'utf8', input: '' }); return { status: r.status, out: r.stdout, all: r.stdout + r.stderr }; };
const send = async (key, name = 'n') => { const r = await fetch(BL + '/events', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify({ name, mail: SECRET }) }); assert.equal(r.status, 202, await r.text()); };
const counts = async () => (await (await fetch(BL + '/status')).json()).counts;
const lines = (...a) => ask('log', dir, ...a, '--json').out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const metric = async (name) => Number((await (await fetch(BL + '/metrics')).text()).split('\n').find((l) => l.startsWith(name + ' '))?.split(' ').pop());

let depot = await listen(shop, TO), sourceOff = false, sourceServer, r;
const depotOff = () => new Promise((r) => { depot.close(r); depot.closeAllConnections(); });
try {
  await start();
  for (let i = 0; i < 5; i++) await send(`a${i}`);
  await until('5 parcels', () => made.size === 5);
  assert.equal(ask('health', dir, '--ready').status, 0);

  // An outage.
  await depotOff();
  for (let i = 0; i < 200; i++) await send(`b${i}`);
  await until('the alert', () => alerts.length === 1);
  const [down] = alerts;
  assert(down.what === 'unreachable' && down.state === 'trouble' && /hasn't taken anything for/.test(down.text), JSON.stringify(down));
  assert.equal((await fetch(BL + '/health')).status, 200);
  const ready = await fetch(BL + '/ready');
  assert(ready.status === 503 && (await ready.json()).able === false);
  assert(ask('health', dir).status === 0 && ask('health', dir, '--ready').status === 1);
  assert(await metric('bloodline_oldest_waiting_seconds{integration="link"}') >= 1);
  assert.equal(await metric('bloodline_events{integration="link",state="waiting"}'), 200);
  // A restart in the middle doesn't tell it again, once Bloodline has noted that it was told.
  await until('that it is noted', () => log.includes('told the address in tell: unreachable'));
  assert.equal(await end('SIGKILL'), null);
  await start();
  await wait(2500);
  depot = await listen(shop, TO);
  await until('all that waited', () => made.size === 205, 30000);
  await until('the good news', () => alerts.length === 2);
  assert(alerts[1].what === 'unreachable' && alerts[1].state === 'well', JSON.stringify(alerts[1]));
  await wait(1500);
  assert.equal(alerts.length, 2);
  assert.equal(await metric('bloodline_destination_reachable{integration="link"}'), 1);
  said('the destination off for 200 events, and Bloodline killed meanwhile: one alert, and one when it is back; `health` tells alive from able to deliver');

  // One that stops, is corrected and goes again.
  hookDown = true;
  await send('c1', 'bad');
  await send('c2', 'bad');
  await until('two that stopped', async () => (await counts()).failed === 2);
  const first = lines('c1');
  assert.deepEqual(first.map((x) => [x.what, x.status, x.version]), [['came', 0, 0], ['stopped', 422, 1]]);
  assert.equal(first[1].why, 'the destination answered 422, about label');
  assert.deepEqual(lines('--state', 'stopped').map((x) => x.key), ['c2', 'c1']);
  assert.deepEqual(lines('--state', 'stopped', '--until', '1h'), []);
  assert.equal(lines('--since', '1h').length, 207);
  assert.match(ask('log', dir, '--state', 'stopped', '--last', '1').out, /^\S+Z  c2  stopped, 1 try, \S+Z, version 1: the destination answered 422, about label\n$/);
  // An address that doesn't answer is said without giving it away.
  await until('the note', () => log.includes("can't tell the address in tell, trying again: it answered 500"));
  hookDown = false;
  write({ ...contract, fields: [rule('label', ['name'], [{ op: 'map', arg: '', cases: [{ is: 'bad', then: 'good' }, { is: '*', then: 'other' }] }]), contract.fields[1]] });
  await until('the new contract', () => log.includes('from now on the new one is used'));
  assert.equal(ask('retry', dir, 'c1').status, 0);
  await until('c1', () => made.get('link:c1')?.label === 'good');
  assert.equal((await counts()).failed, 1);
  assert.deepEqual(lines('c1').map((x) => x.what), ['came', 'stopped', 'back', 'sent']);
  assert.equal(lines('c1').at(-1).version, 2);
  // Dropped, with a reason, and only after a yes.
  assert(ask('drop', dir, 'c2').status === 2 && ask('drop', dir, 'c2', '--why', 'made by hand').status === 1);
  assert.equal(ask('drop', dir, 'c2', '--why', 'made by hand', '--yes').status, 0);
  assert.equal((await counts()).failed, 0);
  assert(lines('c2').at(-1).why === 'made by hand' && ask('retry', dir, 'c2').status === 1);
  said('a stopped event says which value was refused, goes again alone once the rule is right, and another is dropped with a reason');

  // Delivered ones, on purpose.
  const before = asked.length;
  assert(/was delivered. To send it again on purpose/.test(ask('retry', dir, 'a1').all));
  const no = ask('retry', dir, 'a1', '--delivered');
  assert(no.status === 1 && /ONE WITHOUT A GUARD MAKES A SECOND RECORD/.test(no.all) && /Nothing was changed/.test(no.all));
  await wait(500);
  assert.equal(asked.length, before);
  assert.equal(ask('retry', dir, 'a1', '--delivered', '--yes').status, 0);
  await until('a1 again', () => asked.length === before + 1);
  assert.equal(asked.at(-1).key, 'link:a1');
  assert.equal(made.size, 206);
  await until('a1 noted', async () => (await counts()).pending === 0);
  said('a delivered event goes out again only after a warning and a yes, under the same key, and the destination makes nothing twice');

  // A bad rule under load, and back.
  const labels = () => [...made].filter(([k]) => k.startsWith('link:d')).map(([, v]) => v.label);
  slow = 15;
  let going = true, n = 0;
  const load = (async () => { while (going) { await send(`d${n++}`); await wait(4); } })();
  await until('some', () => labels().includes('other'));
  const list = ask('versions', dir);
  assert.match(list.out, /^1  \S+Z\n2  \S+Z  the latest in force\n {5}label: name: bad is good, \* is other, it was name$/m);
  assert.equal(ask('restore', dir, '1').status, 1);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).fields[0].steps.length, 1);
  assert.equal(ask('restore', dir, '1', '--yes').status, 0);
  await until('the old rule', () => labels().includes('n'));
  await wait(300);
  going = false;
  await load;
  await until('all of them', () => labels().length === n);
  const all = labels(), turn = Object.fromEntries(['other', 'n'].map((l) => [l, all.filter((x) => x === l).length]));
  assert(turn.other > 0 && turn.n > 0 && turn.other + turn.n === n, JSON.stringify(turn));
  // The log says with which rules each one went.
  await until('all noted', async () => (await counts()).pending === 0);
  for (const e of lines().filter((x) => x.key.startsWith('d'))) assert.equal(made.get('link:' + e.key).label, e.version === 2 ? 'other' : 'n', JSON.stringify(e));
  assert.deepEqual(readdirSync(join(dir, 'versions')).filter((f) => f.endsWith('.json')).map((f) => f.split('-')[0]).sort(), ['1', '2', '3']);
  said(`a rule put back while ${n} events went through: none lost, none stopped, and the log knows which version each went with (${turn.other} and ${turn.n})`);

  // Told to stop while requests are under way.
  if (!win) {
    slow = 400;
    const twice = asked.length;
    for (let i = 0; i < 60; i++) await send(`e${i}`);
    await until('requests under way', () => open >= 4);
    const under = open, code = await end('SIGTERM');
    assert.equal(code, 0);
    assert.equal(open, 0);
    assert.match(log, /stopping: what is under way is finished first[\s\S]*link: stopped/);
    const kept = [...made.keys()].filter((k) => k.startsWith('link:e')).length;
    assert(kept >= under && kept < 60, `${kept}`);
    assert.equal(ask('health', dir).status, 1);
    // The log is there without the process, and knows what is still to go.
    assert.equal(lines('--state', 'waiting').length, 60 - kept);
    slow = 0;
    await start();
    await until('the rest', () => [...made.keys()].filter((k) => k.startsWith('link:e')).length === 60);
    assert.equal(asked.length - twice, 60);
    said(`SIGTERM with ${under} requests under way: they are finished and noted, the other ${60 - kept} go at the next start, and none is sent twice`);
  }

  // A source that is read, page by page, whose orders become a record for each line.
  const RP = await free(), reader = join(work, 'reader'), orders = [], line = (id, n) => ({ id, paid: true, mail: SECRET, lines: Array.from({ length: n }, (_, i) => ({ id: `${id}-${i}`, name: 'n' })) });
  let slowly = 0, pages = 0;
  const source = await listen(async (q, a) => {
    if (sourceOff) return a.writeHead(500).end(JSON.stringify({ detail: `no list for ${SECRET}` }));
    const page = Number(new URL(q.url, 'http://x').searchParams.get('page') ?? 1);
    const rows = orders.slice((page - 1) * 2, page * 2);
    pages++;
    await wait(slowly);
    a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows));
  });
  sourceServer = source;
  mkdirSync(reader);
  writeFileSync(join(reader, 'tell'), readFileSync(join(dir, 'tell')));
  writeFileSync(join(reader, 'contract.json'), JSON.stringify({
    ...contract, name: 'reader', scope: 'reader', port: RP, from: { app: 'shop', type: 'orders.ts:Order' }, start: { by: 'poll', every: '1s', url: `http://127.0.0.1:${source.address().port}/orders`, key: 'id', pages: 'page page' },
    only: [{ value: 'paid', is: 'is', arg: 'true' }], each: 'lines[]', each_key: 'lines[].id', at_once: 1, fields: [rule('label', ['lines[].name']), rule('mail', ['mail'])],
  }));
  const read = (...a) => ask('log', reader, ...a, '--json').out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const startReader = async () => { r = spawn(exe, ['run', reader], { stdio: ['ignore', 'ignore', 'pipe'] }); r.stderr.on('data', (d) => { log += d; }); await until('the reader', async () => (await fetch(`http://127.0.0.1:${RP}/health`)).ok); };
  const endReader = (signal) => new Promise((done) => { r.once('exit', (code) => done(code)); r.kill(signal); });
  const arrived = (id) => [...made.keys()].filter((k) => k.startsWith(`reader:${id}/`)).length;
  for (let i = 0; i < 5; i++) orders.push(line(`old${i}`, 1));
  slowly = 300;
  await startReader();
  await until('the first look', () => pages >= 1);
  if (!win) {
    // The first look tells what was there before: cut in half, what comes now would pass for old.
    assert.equal(await endReader('SIGTERM'), 0);
    assert.match(log, /reader: 5 records were at .* already and stay out/);
    orders.push(line('new', 40), { ...line('unpaid', 2), paid: false });
    slowly = 0;
    slow = 50;
    const from = asked.length;
    await startReader();
    await until('some lines', () => arrived('new') >= 3);
    assert.equal(await endReader('SIGTERM'), 0);
    const half = arrived('new');
    assert(half < 40, `${half}`);
    // What arrived is in the log already, line by line, and the order still waits.
    assert.equal(read('new').filter((x) => x.item && x.what === 'sent').length, half);
    assert.equal(read('--state', 'waiting').find((x) => x.key === 'new')?.key, 'new');
    slow = 0;
    await startReader();
    await until('all its lines', () => arrived('new') === 40);
    await until('the one that is left out', () => read('--state', 'left').length === 1);
    assert.equal(read('--state', 'left')[0].key, 'unpaid');
    await until('its end', () => read('--state', 'delivered').length === 1);
    assert.equal(read('--state', 'delivered')[0].why, '40 items');
    assert(arrived('old0') === 0 && asked.length - from === 40);
    said(`SIGTERM in the first look at a list, and after ${half} of the 40 lines of an order: what came later goes, each line once, and the log has them line by line`);
  }
  const told = alerts.length;
  sourceOff = true;
  await until('the alert about the source', () => alerts.length > told);
  assert(alerts.at(-1).what === 'unreadable' && alerts.at(-1).integration === 'reader', JSON.stringify(alerts.at(-1)));
  assert.equal((await fetch(`http://127.0.0.1:${RP}/ready`)).status, 503);
  assert.match(await (await fetch(`http://127.0.0.1:${RP}/metrics`)).text(), /bloodline_source_readable{integration="reader"} 0/);
  sourceOff = false;
  await until('the source is back', () => alerts.length === told + 2);
  assert(alerts.at(-1).what === 'unreadable' && alerts.at(-1).state === 'well');
  assert.equal((await fetch(`http://127.0.0.1:${RP}/ready`)).status, 200);
  const outside = log.split('\n').filter((l) => !l.includes("reader: can't read"));     // what the source said is for the person at the terminal
  said('a list that can\'t be read makes one alert of its own, and one when it is back');

  // What no log and no alert may have. The queue has the bodies, as before.
  const everything = outside.join('\n') + JSON.stringify(read()) + JSON.stringify(read('new')) + JSON.stringify(alerts) + JSON.stringify(lines()) + lines().map((x) => ask('log', dir, x.key).out).slice(0, 5).join('') + (await (await fetch(BL + '/metrics')).text()) + ask('log', dir, '--last', '1000').out + ask('versions', dir).out;
  assert(!everything.includes(SECRET) && !everything.includes('T0P5ECRET'));
  assert.match(JSON.stringify(ask('status', dir).out), /0 failed/);
  said('nobody\'s data and no secret address in the output, the log, the alerts, the numbers or the versions');

  // The first word to an address, and the file that only its owner reads.
  rmSync(join(dir, 'tell'));
  const t = spawn(exe, ['tell', dir], { stdio: ['pipe', 'pipe', 'inherit'] }), heard = alerts.length;
  let words = '';
  t.stdout.on('data', (d) => { words += d; if (/> $/.test(words)) t.stdin.write([`http://127.0.0.1:${hook.address().port}${PATH_SECRET}`, '30m', '24h'][words.split('> ').length - 2] + '\n'); });
  assert.equal(await new Promise((r) => t.on('exit', r)), 0, words);
  assert(alerts.length === heard + 1 && /this is where Bloodline will tell you/.test(alerts.at(-1).text));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).tell, [{ form: 'json', file: 'tell', down: '30m', quiet: '24h' }]);
  if (!win) assert.equal(statSync(join(dir, 'tell')).mode & 0o777, 0o600);
  assert(readFileSync(join(dir, '.gitignore'), 'utf8').split('\n').includes('tell'));
  said('`tell` asks for the address, keeps it out of the contract and of git, and shows that it works');

  // The service, with a stand-in for systemctl.
  if (process.platform === 'linux') {
    const bin = join(work, 'bin'), calls = join(work, 'calls');
    mkdirSync(bin);
    writeFileSync(join(bin, 'systemctl'), `#!/bin/sh\necho "$@" >> '${calls}'\n`);
    chmodSync(join(bin, 'systemctl'), 0o755);
    const r = spawnSync(exe, ['service', dir, '--yes'], { encoding: 'utf8', env: { ...process.env, PATH: bin + delimiter + process.env.PATH, XDG_CONFIG_HOME: join(work, 'config') } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n'), ['--user daemon-reload', '--user enable bloodline-link', '--user restart bloodline-link']);
    const unit = join(work, 'config/systemd/user/bloodline-link.service');
    assert.match(readFileSync(unit, 'utf8'), /^ExecStart=".*bloodline" run ".*link"$/m);
    const real = spawnSync('systemd-analyze', ['--user', 'verify', unit], { encoding: 'utf8', env: { ...process.env, XDG_RUNTIME_DIR: work } });
    // It says nothing of the unit where it can't work, as in some containers.
    const checked = !real.error && !/Failed to (initialize|lookup)/.test(real.stderr);
    if (checked) assert(real.status === 0 && !/bloodline-link/.test(real.stderr), real.stderr);
    said(`one command makes it a service${!checked ? '' : ', and systemd finds nothing wrong with the unit'}`);
  }
} finally {
  await end('SIGKILL');
  r?.kill('SIGKILL');
  sourceServer?.close(); sourceServer?.closeAllConnections();
  hook.close(); hook.closeAllConnections();
  await depotOff();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
