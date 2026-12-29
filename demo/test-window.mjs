// node demo/test-window.mjs : connects the two real apps with what the window's buttons do, and nothing at a terminal: the questions, the
// lines in both apps, starting and stopping, and a changed rule. Uses ports 3001, 8001 and 8787; at the end it stops what it started and
// deletes the copies. First: blood build city.check.main -o city-check (on Windows, -o city-check.exe).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const demo = dirname(fileURLToPath(import.meta.url)), exe = join(demo, '..', 'city-check' + (process.platform === 'win32' ? '.exe' : '')), work = realpathSync(mkdtempSync(join(tmpdir(), 'bloodline-window-')));
for (const d of ['storefront', 'warehouse']) cpSync(join(demo, d), join(work, d), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
const SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001', BL = 'http://127.0.0.1:8787', running = new Set();
const run = (cmd, args, cwd, env = {}, stdio = 'ignore') => { const c = spawn(cmd, args, { cwd: join(work, cwd), env: { ...process.env, ...env }, stdio }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const get = async (url) => (await fetch(url)).json();
const until = async (what, test, ms = 25000) => { for (const end = Date.now() + ms; ; ) { const v = await Promise.resolve().then(test).catch((e) => { if (e.code === 'ERR_ASSERTION') throw e; }); if (v) return v; if (Date.now() > end) throw new Error(`never happened: ${what}\n${JSON.stringify(now, null, 1)}\n${await fetch(BL + '/status').then((r) => r.text(), () => '')}`); await new Promise((r) => setTimeout(r, 50)); } };
const order = async (n) => { const r = await fetch(SHOP + '/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: readFileSync(join(demo, 'expected', `order-${n}.json`)) }); assert.equal(r.status, 201); return r.json(); };
const shipments = (o) => get(`${WH}/shipments?client_reference=${o.orderNumber}`);
const answers = () => fetch(BL + '/status').then((r) => r.ok, () => false);
const said = (s) => console.log('ok  ' + s);

let now, eye, lines;
const open = () => { eye = run(exe, ['--window'], '.', { BLOODLINE_HOME: join(work, 'home'), PATH: dirname(process.execPath) }, ['pipe', 'pipe', 'inherit']); lines = createInterface({ input: eye.stdout })[Symbol.asyncIterator](); };
const press = async (what = 'look') => { eye.stdin.write(what + '\n'); return (now = JSON.parse((await lines.next()).value)); };
/** The next question, once it's there. */
const asked = (what) => until(what, async () => (await press()).form ?? (now.ended && assert.fail(`it ended before ${what}: ${now.said.join('\n')}`)));
const answer = async (form, text) => { await press('say ' + text); };
/** Answers by what is asked, until `done`. */
const through = async (known) => {
  const seen = [];
  for (;;) {
    const f = await asked('a question');
    seen.push(f.title);
    if (f.kind === 'done') return { seen, last: f };
    assert(seen.length < 60, seen.join('\n'));
    if (f.kind === 'rules') { const open = f.options.filter((o) => o.alert); assert.deepEqual(open, []); }
    await answer(f, f.title in known ? known[f.title] : f.kind === 'rules' || f.kind === 'value' ? '' : f.usual);
  }
};

try {
  open();
  assert.deepEqual((await press()).lines, []);
  await press('new');
  await press('go');
  assert.match(now.hint, /two folders/);
  await press(`box 0 ${work}/store`);
  assert.deepEqual(now.like[0].map((f) => f.replaceAll('\\', '/')), [`${work.replaceAll('\\', '/')}/storefront`]);
  await press(`box 0 ${work}/storefront/`);
  assert(now.like[1][0].endsWith('/warehouse'));     // what lies beside the first app is offered for the second
  await press(`box 1 ${work}/storefront`);
  await press('go');
  assert.match(now.hint, /same folder/);
  await press(`box 1 ${work}/warehouse`);
  await press('go');
  said('two folders, chosen with what is offered; a wrong choice is said and nothing starts');

  const before = readFileSync(join(work, 'storefront/src/orders.ts'), 'utf8');
  const known = {
    'What should storefront send to warehouse?': '1', 'What does AT become?': 'AUT', 'The day in which time zone?': 'Europe/Rome', 'Where does warehouse answer?': WH, "When a Shipment of warehouse changes, should its Order in storefront change too? You'd have to say the line of warehouse where a Shipment changes, which its code doesn't tell me.": 'y',
    // Looked up when it's asked, since the guard against repeats goes into the same file before.
    get 'After which line has a Shipment changed, and what holds it there?'() { return `main.py:${readFileSync(join(work, 'warehouse/main.py'), 'utf8').split('\n').indexOf('    return shipped') + 1} shipped`; },
    ...Object.fromEntries(Object.entries({ client_reference: 'orderNumber', site_code: '=VR2', service: '=ECO', release_date: 'paidAt', 'rows[].article_code': 'upper lines[].sku', 'rows[].description': 'lines[].title', 'declared_value.amount': 'totalCents' }).map(([k, v]) => [`What goes into ${k}?`, v])),
  };
  // Until the question before the lines are written, the apps stay as they are.
  const { seen, last } = await through(known);
  assert(seen.some((t) => t.includes('Write them')) && last.usual === 'start', seen.join('\n'));
  const after = readFileSync(join(work, 'storefront/src/orders.ts'), 'utf8');
  assert(after !== before && after.includes('sendToBloodline(order') && existsSync(join(work, 'warehouse/once_per_key.py')));
  assert(!(await answers()));
  said(`connected in ${seen.length - 1} answers: the lines are in both apps`);

  await press('start');
  assert.match(now.notice, /Started/);
  assert.equal(now.lines.length, 1);
  assert(now.lines[0].replaceAll('\\', '/').endsWith('home/storefront-to-warehouse'));
  run('python', ['-B', 'main.py'], 'warehouse', { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') });
  run(process.execPath, ['--no-warnings', 'src/server.ts'], 'storefront', { PORT: '3001', DATABASE_PATH: 'demo.db' });
  await Promise.all([SHOP + '/health', WH + '/health', BL + '/status'].map((u) => until(u, async () => (await fetch(u)).ok)));
  const first = await order(1);
  const [parcel] = await until('the first order', async () => { const l = await shipments(first); return l.length && l; });
  assert.equal(parcel.site_code, 'VR2');
  said('started from the window: an order of the shop is in the warehouse');

  await press('stop 0');
  assert.equal(now.mine, 0);
  await until('it stops', async () => !(await answers()));
  const second = await order(2);
  assert.deepEqual(await shipments(second), []);
  await press('tool 0 rules');
  const rules = await asked('the rules');
  assert.equal(rules.kind, 'rules');
  await answer(rules, rules.options.find((o) => o.name === 'service').say);
  await answer(await asked('the value'), '=PRI');
  assert.equal((await asked('the rules again')).options.find((o) => o.name === 'service').note, 'always "PRI"');
  await through({});
  await press('leave');
  await press('start 0');
  await until('the order that waited', async () => (await shipments(second)).length === 1);
  const contract = JSON.parse(readFileSync(join(work, 'home/storefront-to-warehouse/contract.json'), 'utf8'));
  assert.equal(contract.fields.find((f) => f.to === 'service').steps[0].arg, '"PRI"');
  said('stopped, one rule changed and started again: the order that waited arrived, once');

  await press('tool 0 check');
  await until('the check', async () => (await press()).ended);
  assert(now.good && now.said.some((l) => l.includes('0 breaks')), now.said.join('\n'));
  await press('leave');
  await stop(eye);
  await until('it ends with the window', async () => !(await answers()));
  open();
  assert.equal((await press()).lines.length, 1);
  said('the apps are checked; without the window nothing runs, and a new one knows the integration');
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
