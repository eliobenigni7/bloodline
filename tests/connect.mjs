// node tests/connect.mjs : connects copies of the two apps with `bloodline connect`, and tests real deliveries and failures.
// Uses ports 3001, 8001 and 8787. At the end it stops what it started and deletes the copies.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), demo = join(here, '..', 'demo'), ext = process.platform === 'win32' ? '.exe' : '', exe = join(here, '..', 'bloodline' + ext), work = mkdtempSync(join(tmpdir(), 'bloodline-demo-'));
for (const d of ['storefront', 'warehouse']) cpSync(join(demo, d), join(work, d), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
const edit = (file, from, to) => { const t = readFileSync(join(work, file), 'utf8'); assert(t.includes(from), file); writeFileSync(join(work, file), t.replace(from, to)); };

// The command that a person types, and all the answers it needs when Claude Code isn't on the PATH. It writes the contract and puts the pieces into the two apps.
const answers = [
  '',                                                 // the first record that it proposes
  'orderNumber', '=VR2', 'deliveryMethod', 'ECO', 'PRI', '', 'paidAt', 'Europe/Rome', '', '', '', 'AUT', '', 'upper sku', '1', 'subtotalCents - discountCents', '',
  '5', 'deliveryAddress.lastName + deliveryAddress.firstName', '7', 'street + houseNumber', '8', 'addressLine2', '11', 'province', '18', 'unitWeightGrams * quantity', '23', 'deliveryNote',
  '', '', '', 'n', '', '', 'n',                       // that's right, there it answers, no key, nothing comes back, no third app, write the lines, don't start it yet
];
const made = spawnSync(exe, ['connect', 'storefront', 'warehouse', 'integration'], { cwd: work, encoding: 'utf8', input: answers.join('\n') + '\n', env: { SystemRoot: process.env.SystemRoot ?? '' } });
assert.match(made.stdout, /^Done: every new Order of storefront goes to warehouse/m, made.stdout + made.stderr);
const rules = (file) => JSON.parse(readFileSync(file, 'utf8')).fields.map((r) => r.status === 'ok' ? [r.to, r.from, r.steps] : [r.to]);
assert.deepEqual(rules(join(work, 'integration/contract.json')), rules(join(demo, 'integration/contract.json')));

const SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001', BL = 'http://127.0.0.1:8787', running = new Set();
const run = (cmd, args, cwd, env = {}) => { const c = spawn(cmd, args, { cwd: join(work, cwd), env: { ...process.env, ...env }, stdio: 'ignore' }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const shop = () => run(process.execPath, ['--no-warnings', 'src/server.ts'], 'storefront', { PORT: '3001', DATABASE_PATH: 'demo.db' });
const warehouse = () => run('python', ['-B', 'main.py'], 'warehouse', { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') });
const bloodline = () => run(exe, ['run', 'integration'], '.');
const call = async (url, body, headers = {}) => { const r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; } };
const until = async (what, test, ms = 15000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error('never happened: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const load = (n) => JSON.parse(readFileSync(join(here, 'expected', n + '.json'), 'utf8'));
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (x === null ? undefined : x)));
const day = (iso) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
const at = (o, p) => p.split('.').reduce((x, k) => x[k], o);
const want = (v, o) => JSON.parse(JSON.stringify(v), (_, x) => { let m; return typeof x !== 'string' ? x : (m = x.match(/^\$ORDER\.(.+)$/)) ? at(o, m[1]) : (m = x.match(/^\$DATE\(ORDER\.(.+)\)$/)) ? day(at(o, m[1])) : x; });
const order = async (n) => { const t = performance.now(), r = await call(SHOP + '/checkout', load('order-' + n)); assert.equal(r.status, 201); return { ...r.body, ms: performance.now() - t }; };
const shipments = async (o) => (await call(`${WH}/shipments?client_reference=${o.orderNumber}`)).body;
const event = async (o) => (await call(BL + '/status')).body;
const said = (s) => console.log('ok  ' + s);

try {
  said(`one command and ${answers.length} answers connect the two apps, with the same rules as demo/integration`);
  let w = warehouse(), b = bloodline(), s = shop();
  await Promise.all([SHOP + '/health', WH + '/health', BL + '/status'].map((u) => until(u, async () => (await fetch(u)).ok)));

  let slowest = 0;
  for (const n of [1, 2, 3, 4]) {
    const t = performance.now(), o = await order(n), [got] = await until('shipment ' + n, async () => { const l = await shipments(o); return l.length && l; });
    slowest = Math.max(slowest, performance.now() - t);
    const { id, status, received_at, ...mine } = plain((await call(`${WH}/shipments/${got.id}`)).body);
    assert.deepEqual(mine, want(load('shipment-' + n), o));
  }
  said(`4 orders become 4 shipments identical to the expected ones, the slowest in ${Math.round(slowest)} ms`);

  const no = [await order(5), await order(6)];
  const st = await until('two refusals', async () => { const v = await event(); return v.failed === 2 || v.counts?.failed === 2 || JSON.stringify(v).split('"failed"').length > 2 ? v : null; });
  for (const o of no) assert.equal((await shipments(o)).length, 0);
  said('pickup in the shop and Switzerland: no shipment, and the reason is readable: ' + JSON.stringify(st.events ?? st.latest ?? st).match(/no case for[^,}]*/g)?.join(' | '));

  await stop(w);
  const late = await order(1);
  await until('in the queue', async () => JSON.stringify(await event()).includes(late.id));
  await stop(b);                                      // killed with an event in the queue
  const blind = await order(2);                       // nobody listens: the shop answers all the same
  assert(blind.ms < 1000);
  await until('on the shop\'s disk', async () => readdirSync(join(work, 'storefront/bloodline-unsent/integration')).filter((n) => n.endsWith('.event')).length === 1);
  await stop(s);                                      // the shop is killed too
  b = bloodline(); s = shop(); w = warehouse();
  for (const o of [late, blind]) await until('delivery after the restart', async () => (await shipments(o)).length === 1, 25000);
  await until('empty folder', async () => readdirSync(join(work, 'storefront/bloodline-unsent/integration')).filter((n) => n.endsWith('.event')).length === 0);
  said(`warehouse off, Bloodline and shop killed: no order lost; with Bloodline off the checkout answers in ${Math.round(blind.ms)} ms`);

  const { ms, ...again } = late;
  // What the sender makes of it, and says that it did.
  const used = JSON.parse(/const used = (\{.*\});/.exec(readFileSync(join(work, 'integration/send-to-bloodline.ts'), 'utf8'))[1]);
  const part = (v, f) => f === true || v === null ? v : Array.isArray(f) ? v.map((x) => part(x, f[0])) : Object.fromEntries(Object.keys(f).filter((k) => k in v).map((k) => [k, part(v[k], f[k])]));
  assert.equal((await call(BL + '/events', part(again, used), { 'idempotency-key': late.id })).status, 200);
  const body = want(load('shipment-1'), late);      // as Bloodline would do after stopping halfway through a delivery
  assert.equal((await call(WH + '/shipments', body, { 'idempotency-key': `integration:${late.id}` })).status, 201);
  assert.equal((await shipments(late)).length, 1);
  said('the same order repeated twice stays a single shipment');

  const many = await Promise.all(Array.from({ length: 40 }, (_, i) => order(1 + (i % 4))));
  await until('40 shipments', async () => (await Promise.all(many.map(shipments))).every((l) => l.length === 1), 25000);
  said('40 orders at once: 40 shipments, one per order');

  // The warehouse can only create, so for changes something that also takes PUT stands in for it.
  const SECRET = 'scrypt-of-a-password', puts = [], store = createServer((q, r) => { let t = ''; q.on('data', (d) => { t += d; }).on('end', () => { puts.push(`${q.headers.authorization} ${q.method} ${q.url} ${JSON.parse(t).driver_notes}`); setTimeout(() => r.writeHead(200).end(), 30); }); });
  await new Promise((r) => store.listen(0, '127.0.0.1', r));
  process.env.BLOODLINE_UNSENT = join(work, 'changes');
  const { sendToBloodline } = await import(pathToFileURL(join(work, 'integration/send-to-bloodline.ts')).href);
  // As an ORM has them: the lines point back to their order.
  // And they bring along what is nobody's business.
  const whole = (n) => { const o = { ...again, deliveryNote: n, customer: { ...again.customer, passwordHash: SECRET } }; o.buyer = { orders: [o], self: null }; o.buyer.self = o.buyer; return o; };
  const noted = (n) => sendToBloodline(whole(n), again.id), was = (await event()).counts.failed;
  await noted('first change');
  await until('a change that POST can\'t deliver', async () => (await event()).counts.failed === was + 1);
  assert.equal((await shipments(late)).length, 1);
  // What no rule uses never leaves the app: not in the queue, and not on the shop's disk while Bloodline is off.
  await stop(b);
  await noted('seen on disk');
  const [file0] = readdirSync(join(work, 'changes/integration')).filter((f) => f.endsWith('.event')), kept0 = readFileSync(join(work, 'changes/integration', file0), 'utf8');
  assert(kept0.includes('seen on disk') && !kept0.includes(SECRET) && !kept0.includes('passwordHash'));
  for (const f of readdirSync(join(work, 'integration')).filter((f) => f.startsWith('events.db'))) assert(!readFileSync(join(work, 'integration', f)).includes(SECRET), f);
  b = bloodline();
  await until('the shop\'s folder is empty again', async () => !readdirSync(join(work, 'changes/integration')).some((f) => f.endsWith('.event')));
  await until('the change after that one stops too', async () => (await event()).counts.failed === was + 2);
  said('a password\'s hash that comes along with a record is neither sent nor written down');
  writeFileSync(join(work, 'integration/key'), 's3cret\n');
  const file = join(work, 'integration/contract.json'), c = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...c, to: { ...c.to, method: 'PUT', url: `http://127.0.0.1:${store.address().port}/shipments/{client_reference}`, auth: 'Authorization: Bearer {key}' } }));
  await new Promise((r) => setTimeout(r, 1000));
  for (let i = 1; i <= 10; i++) await noted(`change ${i}`);
  await until('10 changes', async () => puts.length === 10 && (await event()).counts.pending === 0);
  assert.deepEqual(puts, Array.from({ length: 10 }, (_, i) => `Bearer s3cret PUT /shipments/${again.orderNumber} change ${i + 1}`));
  assert.equal((await event()).counts.failed, was);
  said('a changed order: never a second shipment by POST; by PUT ten changes arrive in order, with the key that this address wants, and the one that had stopped is gone');

  // A rule starts to use a value that the shop doesn't send yet: nothing goes without it.
  const ruled = readFileSync(file, 'utf8'), changed = JSON.parse(ruled), renew = () => spawnSync(exe, ['sender', 'integration'], { cwd: work, encoding: 'utf8', input: '\n' });
  Object.assign(changed.fields.find((f) => f.to === 'driver_notes'), { from: ['id'] });
  writeFileSync(file, JSON.stringify(changed));
  await new Promise((r) => setTimeout(r, 1000));
  puts.length = 0;
  await noted('without its id');
  await until('an event without what a rule needs', async () => (await event()).counts.failed === was + 1);
  assert.match(JSON.stringify(await event()), /driver_notes: it's made from id, which storefront didn't send: run `bloodline sender integration`/);
  const gaps = spawnSync(exe, ['check', 'integration', '--from', 'storefront'], { cwd: work, encoding: 'utf8' });
  assert(gaps.status === 1 && gaps.stdout.includes("! storefront/src/send-to-bloodline.ts doesn't send id, and driver_notes is made from it"), gaps.stdout);
  assert.equal(renew().status, 0);
  assert.equal(readFileSync(join(work, 'storefront/src/send-to-bloodline.ts'), 'utf8'), readFileSync(join(work, 'integration/send-to-bloodline.ts'), 'utf8'));
  await (await import(pathToFileURL(join(work, 'integration/send-to-bloodline.ts')).href + '?again')).sendToBloodline(whole('with its id'), again.id);
  await until('the record with its id', async () => puts.length === 1 && (await event()).counts.failed === was);
  assert.equal(puts[0], `Bearer s3cret PUT /shipments/${again.orderNumber} ${again.id}`);
  writeFileSync(file, ruled);
  assert.equal(renew().status, 0);
  await new Promise((r) => setTimeout(r, 1000));
  said('a rule that starts to use another value: the event stops and says so, and one command brings the shop up to date');

  // What Knex hands to the code inside a transaction. Undone without an error, it ends like one that is kept.
  const open = (parentTransaction) => {
    const t = { parentTransaction };
    t.executionPromise = new Promise((yes, no) => { t.commit = yes; t.rollback = (why) => (why ? no(why) : yes()); });
    return t;
  };
  puts.length = 0;
  const inside = async (n, t) => { await sendToBloodline(Promise.resolve({ ...again, orderNumber: n, deliveryNote: n }), n, t); return t; };
  const kept = await inside('kept', open()), undone = await inside('preview', open()), failed = await inside('failed', open());
  const outer = open(), inner = await inside('inner', open(outer)), around = open(), within = await inside('within', open(around));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(puts.length, 0);
  assert.equal(readdirSync(join(work, 'changes/integration')).filter((f) => f.endsWith('.held')).length, 5);
  kept.commit(), undone.rollback(), failed.rollback(new Error('no')), inner.commit(), within.commit(), outer.rollback();
  await until('what a transaction kept', async () => puts.length === 1);
  around.commit();
  await until('what the transaction around it kept', async () => puts.length === 2);
  store.close();
  assert.deepEqual(puts.map((p) => p.split(' ').pop()), ['kept', 'within']);
  assert.deepEqual(readdirSync(join(work, 'changes/integration')).filter((f) => f !== '.gitignore'), []);
  said('a record saved in a transaction goes when that and those around it are kept, and never when one is undone, as a preview is');

  // A later version of each app, checked before it runs.
  const check = (...a) => { const r = spawnSync(exe, ['check', join(work, 'integration'), ...a], { encoding: 'utf8' }); return [r.status, r.stdout]; };
  const [shopDir, warehouseDir] = ['storefront', 'warehouse'].map((d) => join(work, d));
  assert.equal(check('--from', shopDir, '--to', warehouseDir)[0], 0);
  edit('storefront/src/types.ts', 'orderNumber: string', 'orderCode: string');
  const [status, told] = check('--from', shopDir);
  assert.equal(status, 1);
  assert.match(told, /^! from orderNumber is gone, and client_reference is made from it: perhaps now it's orderCode \(src\/types\.ts:\d+\)$/m);
  assert.equal(check('--from', shopDir, '--accept')[0], 1);
  assert.equal(check('--to', warehouseDir)[0], 0);
  said('a renamed value in the shop is found in its code, before any order is lost');
  console.log(spawnSync(exe, ['status', 'integration'], { cwd: work, encoding: 'utf8' }).stdout.trim().slice(0, 700));
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
