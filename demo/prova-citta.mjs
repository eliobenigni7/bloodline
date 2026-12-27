// node demo/prova-citta.mjs : le due app e Bloodline veri, e city/check.blood che li guarda come fa la finestra. Ciò che racconta
// dev'essere ciò che è successo. Usa le porte 3001, 8001 e 8787; alla fine ferma ciò che ha avviato e cancella le copie.
// Prima: blood build bloodline.main -o bloodline.exe ; blood build city.check.main -o city-check.exe
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const demo = dirname(fileURLToPath(import.meta.url)), exe = join(demo, '..', 'bloodline.exe'), work = mkdtempSync(join(tmpdir(), 'bloodline-city-'));
const at = (...p) => join(work, 'demo', ...p), dir = at('integration'), file = join(dir, 'contract.json');
for (const d of ['storefront', 'warehouse', 'integration']) cpSync(join(demo, d), at(d), { recursive: true, filter: (f) => !/\.db|\.lock$|__pycache__/.test(f) });
const edit = (f, from, to) => { const t = readFileSync(f, 'utf8'); assert(t.includes(from), f); writeFileSync(f, t.replace(from, to)); };
cpSync(at('integration/send-to-bloodline.ts'), at('storefront/src/send-to-bloodline.ts'));
edit(at('storefront/src/orders.ts'), "import { randomUUID }", "import { sendToBloodline } from './send-to-bloodline.ts';\nimport { randomUUID }");
edit(at('storefront/src/orders.ts'), '  await onOrderPaid(order);\n', '  await onOrderPaid(order);\n  await sendToBloodline(order, String(order.id));\n');
cpSync(at('integration/once_per_key.py'), at('warehouse/once_per_key.py'));
edit(at('warehouse/main.py'), 'import db\n', 'import db\nfrom once_per_key import OncePerKey\n');
edit(at('warehouse/main.py'), 'lifespan=lifespan)\n', 'lifespan=lifespan)\napp.add_middleware(OncePerKey)\n');

const SHOP = 'http://127.0.0.1:3001', WH = 'http://127.0.0.1:8001', BL = 'http://127.0.0.1:8787', running = new Set();
const run = (cmd, args, cwd, env = {}, stdio = 'ignore') => { const c = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const bloodline = () => run(exe, ['run', dir], work);
const get = async (u) => (await fetch(u)).json();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const end = Date.now() + ms; ; ) { const v = await Promise.resolve().then(test).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error('mai successo: ' + what + '\n' + JSON.stringify(line, null, 1)); await wait(50); } };
const order = async (n) => { const r = await fetch(SHOP + '/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: readFileSync(join(demo, 'expected', `ordine-${n}.json`)) }); assert.equal(r.status, 201); return r.json(); };
const shipments = (o) => get(`${WH}/shipments?client_reference=${o.orderNumber}`);
const contract = (change) => { const c = JSON.parse(readFileSync(file, 'utf8')); change(c); writeFileSync(file, JSON.stringify(c, null, 2)); };
const rule = (c, to) => c.fields.find((f) => f.to === to);
const second = () => spawnSync(exe, ['run', dir], { cwd: work, encoding: 'utf8', timeout: 10000 });
const said = (s) => console.log('ok  ' + s);

// Ogni domanda a check è anche uno sguardo: le novità si accumulano in `news`.
let news = [], times = [], line;
const eye = run(join(demo, '..', 'city-check.exe'), [dir], work, {}, ['pipe', 'pipe', 'inherit']);
const answers = createInterface({ input: eye.stdout })[Symbol.asyncIterator]();
const ask = async (q = 'look') => { eye.stdin.write(q + '\n'); const a = JSON.parse((await answers.next()).value); if (a.changes === ask.last) times.push(a.us); ask.last = a.changes; news.push(...a.news); line = a.lines[0]; return a; };
const see = (what, test, ms) => until(what, async () => test(await ask()), ms);
const of = (o) => news.filter((n) => n.slice(1) === o.id).map((n) => n[0]).join('');

try {
  let a = await ask();
  assert.deepEqual([a.news, a.towns.map((t) => t.split(' ')[0]), line.live, line.issue], [[], ['storefront', 'warehouse'], false, '']);
  assert(!a.towns.some((t) => /can't|isn't/.test(t)) && !existsSync(join(dir, 'events.db')));
  said('prima di partire: due città, processo spento, e guardare non crea la coda');

  const w = run('python', ['-B', 'main.py'], at('warehouse'), { PORT: '8001', WAREHOUSE_DB: join(work, 'w.db') });
  run(process.execPath, ['--no-warnings', 'src/server.ts'], at('storefront'), { PORT: '3001', DATABASE_PATH: 'demo.db' });
  let b = bloodline();
  await Promise.all([SHOP + '/health', WH + '/health', BL + '/status'].map((u) => until(u, async () => (await fetch(u)).ok)));
  await see('processo acceso', () => line.live);

  const good = [];
  for (const n of [1, 2, 3, 4]) good.push(await order(n));
  const bad = [await order(5)];
  await see('il primo rifiuto', () => line.failed === 1);
  bad.push(await order(6));
  await see('4 consegne e 2 rifiuti', () => line.sent === 4 && line.failed === 2);
  for (const o of good) { assert.equal(of(o), '+>'); assert.equal((await shipments(o)).length, 1); }
  for (const o of bad) { assert.equal(of(o), '+!'); assert.equal((await shipments(o)).length, 0); }
  assert.equal(news.length, 12);
  assert.deepEqual(line.stuck, [`${bad[1].id}: consignee.country: no case for "CH"`, `${bad[0].id}: service: no case for "pickup"`]);
  assert(line.samples.some((s) => s.startsWith('consignee.country: "CH" -> no case')) && line.samples.some((s) => s.startsWith('declared_value.amount: [')), line.samples.join('\n'));
  said('6 ordini: 6 arrivi, 4 consegne e 2 rifiuti, proprio quelli; il perché e gli esempi vengono dall\'ultimo evento');

  // Una regola da confermare: resta fuori finché non si dice di sì, e il processo se ne accorge da solo.
  // (Il magazzino non conosce la Svizzera: per la prova basta un codice che accetti.)
  contract((c) => { rule(c, 'consignee.phone').status = 'confirm'; rule(c, 'consignee.country').steps[0].cases.push({ is: 'CH', then: 'AUT' }); });
  await see('una conferma attesa', () => line.waiting === 1);
  await wait(1000);
  const phone = async (o) => { const [s] = await until('spedizione', async () => { const l = await shipments(o); return l.length && l; }); return JSON.stringify(await get(`${WH}/shipments/${s.id}`)).includes(o.customer.phone); };
  assert.equal(await phone(await order(1)), false);
  assert.equal((await ask('approve 0 consignee.phone')).said, '');
  assert.match((await ask('approve 0 consignee.phone')).said, /doesn't wait/);
  const t = Date.now();
  while (!(await phone(await order(1)))) assert(Date.now() - t < 1500);
  said(`il sì dato dalla finestra vale per il processo acceso dopo ${Date.now() - t} ms`);

  // Il contratto corretto vale anche per ciò che era già arrivato.
  assert.equal((await ask('again 0 ' + bad[1].id)).said, '');
  await see('il rifiutato consegnato', () => of(bad[1]) === '+!>');
  assert.equal((await shipments(bad[1])).length, 1);
  assert.match((await ask('again 0 ' + bad[1].id)).said, /isn't refused/);
  assert.equal((await ask('again 0')).said, '');
  await see('l\'altro rifiutato di nuovo', () => of(bad[0]) === '+!!' && line.failed === 1);
  said('rimandato uno: consegnato con il contratto nuovo; rimandati tutti: rifiutato di nuovo per la stessa ragione');

  // Contratto rotto: si va avanti con quello di prima.
  const sound = readFileSync(file, 'utf8');
  contract((c) => { c.to.url = 'nowhere'; });
  await until('lo dice /status', async () => /can't be used/.test((await get(BL + '/status')).contract));
  const during = await order(2);
  await see('consegna con il contratto di prima', () => of(during) === '+>');
  assert.match(line.issue, /to\.url/);
  // Porta cambiata: il processo resta dov'è, e un secondo non parte nemmeno sull'altra porta.
  writeFileSync(file, sound);
  assert.match(second().stderr, /already running/);
  contract((c) => { c.port = 8788; });
  await until('lo dice /status', async () => /8788/.test((await get(BL + '/status')).contract));
  const other = second();
  assert(other.status === 1 && /already running/.test(other.stderr), other.stderr);
  writeFileSync(file, sound);
  await until('tutto in ordine', async () => (await get(BL + '/status')).contract === '');
  await see('nessun problema', () => line.issue === '' && line.live);
  said('contratto rotto o porta cambiata: detto, e le consegne continuano; un secondo processo sulla stessa cartella non parte');

  // Quaranta insieme, con il processo ucciso a metà.
  const before = news.length, many = Promise.all(Array.from({ length: 40 }, (_, i) => order(1 + (i % 4))));
  await see('a metà', () => news.length - before > 20);
  await stop(b);
  const burst = await many;
  await see('processo spento', () => !line.live, 8000);
  // Un altro programma sulla stessa porta non è questa integrazione.
  const fake = createServer((q, r) => r.writeHead(q.method === 'GET' ? 200 : 503).end('{"folder":"C:\\\\other","counts":{}}'));
  await new Promise((r) => fake.listen(8787, '127.0.0.1', r));
  for (const end = Date.now() + 5000; Date.now() < end; await wait(250)) { await ask(); assert(!line.live); }
  await new Promise((r) => { fake.close(r); fake.closeAllConnections(); });
  b = bloodline();
  await until('processo pronto', async () => (await fetch(BL + '/status')).ok);
  await order(1);                                    // fa ripartire anche ciò che il negozio aveva da parte
  await see('tutte consegnate', () => burst.every((o) => of(o) === '+>') && line.pending === 0, 30000);
  for (const o of burst) assert.equal((await shipments(o)).length, 1);
  await see('ultima', () => line.live);
  const q = await get(BL + '/status');
  assert.deepEqual([line.pending, line.sent, line.failed], [q.counts.pending, q.counts.sent, q.counts.failed]);
  assert.equal(news.filter((n) => n[0] === '+').length, line.pending + line.sent + line.failed);
  assert.equal(news.filter((n) => n[0] === '>').length, line.sent);
  said(`40 ordini insieme e il processo ucciso a metà: ${line.sent} consegne raccontate su ${line.sent}, nessuna due volte; un altro programma sulla porta non inganna`);

  times = [];
  for (let i = 0; i < 40; i++) { await ask(); await wait(25); }
  times.sort((x, y) => x - y);
  said(`uno sguardo quando non succede niente: ${times[times.length >> 1]} µs in mezzo, ${times.at(-1)} al massimo, su ${times.length}`);

  await stop(b); await stop(w);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await see('cartella sparita', () => /can't be found/.test(line.issue) && line.sent === 0);
  assert(!existsSync(dir));
  const closing = Date.now();
  eye.stdin.end();
  await new Promise((r) => eye.exitCode !== null ? r() : eye.once('exit', r));
  assert(eye.exitCode === 0 && Date.now() - closing < 1500);
  said(`cartella cancellata: detto e non ricreata; chiudere richiede ${Date.now() - closing} ms`);
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
