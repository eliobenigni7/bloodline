// node demo/prova.mjs : collega copie delle due app come dice demo/integration/README.md e prova consegne e guasti veri.
// Usa le porte 3001, 8001 e 8787. Alla fine ferma ciò che ha avviato e cancella le copie.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const demo = dirname(fileURLToPath(import.meta.url)), exe = join(demo, '..', 'bloodline.exe'), work = mkdtempSync(join(tmpdir(), 'bloodline-demo-'));
for (const d of ['storefront', 'warehouse', 'integration']) cpSync(join(demo, d), join(work, d), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
const edit = (file, from, to) => { const t = readFileSync(join(work, file), 'utf8'); assert(t.includes(from), file); writeFileSync(join(work, file), t.replace(from, to)); };

// Le uniche modifiche alle due app: due righe per parte.
cpSync(join(work, 'integration/send-to-bloodline.ts'), join(work, 'storefront/src/send-to-bloodline.ts'));
edit('storefront/src/orders.ts', "import { randomUUID }", "import { sendToBloodline } from './send-to-bloodline.ts';\nimport { randomUUID }");
edit('storefront/src/orders.ts', '  await onOrderPaid(order);\n', '  await onOrderPaid(order);\n  await sendToBloodline(order, String(order.id));\n');
cpSync(join(work, 'integration/once_per_key.py'), join(work, 'warehouse/once_per_key.py'));
edit('warehouse/main.py', 'import db\n', 'import db\nfrom once_per_key import OncePerKey\n');
edit('warehouse/main.py', 'lifespan=lifespan)\n', 'lifespan=lifespan)\napp.add_middleware(OncePerKey)\n');

const SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001', BL = 'http://127.0.0.1:8787', running = new Set();
const run = (cmd, args, cwd, env = {}) => { const c = spawn(cmd, args, { cwd: join(work, cwd), env: { ...process.env, ...env }, stdio: 'ignore' }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const shop = () => run(process.execPath, ['--no-warnings', 'src/server.ts'], 'storefront', { PORT: '3001', DATABASE_PATH: 'demo.db' });
const warehouse = () => run('python', ['-B', 'main.py'], 'warehouse', { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') });
const bloodline = () => run(exe, ['run', 'integration'], '.');
const call = async (url, body, headers = {}) => { const r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; } };
const until = async (what, test, ms = 15000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error('mai successo: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const load = (n) => JSON.parse(readFileSync(join(demo, 'expected', n + '.json'), 'utf8'));
const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (x === null ? undefined : x)));
const day = (iso) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
const at = (o, p) => p.split('.').reduce((x, k) => x[k], o);
const want = (v, o) => JSON.parse(JSON.stringify(v), (_, x) => { let m; return typeof x !== 'string' ? x : (m = x.match(/^\$ORDER\.(.+)$/)) ? at(o, m[1]) : (m = x.match(/^\$DATE\(ORDER\.(.+)\)$/)) ? day(at(o, m[1])) : x; });
const order = async (n) => { const t = performance.now(), r = await call(SHOP + '/checkout', load('ordine-' + n)); assert.equal(r.status, 201); return { ...r.body, ms: performance.now() - t }; };
const shipments = async (o) => (await call(`${WH}/shipments?client_reference=${o.orderNumber}`)).body;
const event = async (o) => (await call(BL + '/status')).body;
const said = (s) => console.log('ok  ' + s);

try {
  let w = warehouse(), b = bloodline(), s = shop();
  await Promise.all([SHOP + '/health', WH + '/health', BL + '/status'].map((u) => until(u, async () => (await fetch(u)).ok)));

  let slowest = 0;
  for (const n of [1, 2, 3, 4]) {
    const t = performance.now(), o = await order(n), [got] = await until('spedizione ' + n, async () => { const l = await shipments(o); return l.length && l; });
    slowest = Math.max(slowest, performance.now() - t);
    const { id, status, received_at, ...mine } = plain((await call(`${WH}/shipments/${got.id}`)).body);
    assert.deepEqual(mine, want(load('spedizione-' + n), o));
  }
  said(`4 ordini diventano 4 spedizioni identiche a quelle attese, la più lenta in ${Math.round(slowest)} ms`);

  const no = [await order(5), await order(6)];
  const st = await until('due rifiuti', async () => { const v = await event(); return v.failed === 2 || v.counts?.failed === 2 || JSON.stringify(v).split('"failed"').length > 2 ? v : null; });
  for (const o of no) assert.equal((await shipments(o)).length, 0);
  said('ritiro in negozio e Svizzera: nessuna spedizione, e il motivo è leggibile: ' + JSON.stringify(st.events ?? st.latest ?? st).match(/no case for[^,}]*/g)?.join(' | '));

  await stop(w);
  const late = await order(1);
  await until('in coda', async () => JSON.stringify(await event()).includes(late.id));
  await stop(b);                                      // ucciso con un evento in coda
  const blind = await order(2);                       // nessuno ascolta: il negozio risponde lo stesso
  assert(blind.ms < 1000);
  await until('sul disco del negozio', async () => readdirSync(join(work, 'storefront/bloodline-unsent')).length === 1);
  await stop(s);                                      // ucciso anche il negozio
  b = bloodline(); s = shop(); w = warehouse();
  for (const o of [late, blind]) await until('consegna dopo il riavvio', async () => (await shipments(o)).length === 1, 25000);
  await until('cartella vuota', async () => readdirSync(join(work, 'storefront/bloodline-unsent')).length === 0);
  said(`magazzino spento, Bloodline e negozio uccisi: nessun ordine perso; il checkout con Bloodline spento risponde in ${Math.round(blind.ms)} ms`);

  const { ms, ...again } = late;
  assert.equal((await call(BL + '/events', again, { 'idempotency-key': late.id })).status, 200);
  const body = want(load('spedizione-1'), late);      // come farebbe Bloodline dopo un arresto a metà consegna
  assert.equal((await call(WH + '/shipments', body, { 'idempotency-key': late.id })).status, 201);
  assert.equal((await shipments(late)).length, 1);
  said('lo stesso ordine ripetuto due volte resta una spedizione sola');

  const many = await Promise.all(Array.from({ length: 40 }, (_, i) => order(1 + (i % 4))));
  await until('40 spedizioni', async () => (await Promise.all(many.map(shipments))).every((l) => l.length === 1), 25000);
  said('40 ordini insieme: 40 spedizioni, una per ordine');
  console.log(spawnSync(exe, ['status', 'integration'], { cwd: work, encoding: 'utf8' }).stdout.trim().slice(0, 700));
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
