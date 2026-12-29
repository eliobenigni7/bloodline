// node tests/discover.mjs : the first launch, with what the window's buttons do: the apps on the computer are found, an AI proposes what
// to connect, and one of its ideas becomes an integration. The AI is a stand-in called claude, so that it costs nothing. Uses no port; at
// the end it deletes the copies. First: blood build city.check.main -o city-check. Not on Windows, where a script can't stand in for a program.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), demo = join(here, '..', 'demo'), exe = join(here, '..', 'city-check'), work = realpathSync(mkdtempSync(join(tmpdir(), 'bloodline-discover-')));
for (const d of ['storefront', 'warehouse', 'caldaservice', 'fatturaufficio']) cpSync(join(demo, d), join(work, 'projects', d), { recursive: true, filter: (f) => !/\.db|__pycache__/.test(f) });
const file = (name, text) => { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); };
file('projects/notes/package.json', '{"name":"notes"}');
file('Library/thing/package.json', '{}');
const said = (s) => console.log('ok  ' + s);

const order = { name: 'Order', file: 'src/types.ts', line: 1, quote: 'export interface Order' };
const parcel = { name: 'ShipmentIn', file: 'models.py', line: 1, quote: 'class ShipmentIn' };
const draft = { name: 'InvoiceDraftInput', file: 'src/types.ts', line: 1, quote: 'export interface InvoiceDraftInput' };
const send = { method: 'POST', path: '/shipments', file: 'main.py', line: 28, quote: '@app.post("/shipments"' };
const idea = (title, to_app, to, route, from = order) => ({ title, why: 'Nobody types it twice.', from_app: 'storefront', to_app, from, to, route });
const IDEAS = {
  apps: [{ name: 'storefront', about: 'Takes the orders of an online shop.', records: ['order'] }], note: '',
  ideas: [
    idea('Every order becomes a shipment', 'warehouse', parcel, send),
    idea('An app that nobody chose', 'caldaservice', parcel, send),
    idea('A record that is not there', 'warehouse', parcel, send, { ...order, name: 'Refund', quote: 'export interface Refund' }),
  ],
};
const WISHED = { apps: [], note: '', ideas: [idea('Every order gets an invoice draft', 'fatturaufficio', draft, { method: 'POST', path: '/api/drafts', file: 'src/server.ts', line: 1, quote: 'no such line in there' })] };
file('bin/claude', `#!${process.execPath}
const { appendFileSync, readFileSync } = require('fs'), a = process.argv.slice(2);
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
const ideas = a[a.indexOf('--json-schema') + 1].includes('"ideas"'), brief = readFileSync('brief.md', 'utf8');
appendFileSync(${JSON.stringify(join(work, 'asked.txt'))}, JSON.stringify({ ideas, a, brief }) + '\\n');
const P = ${JSON.stringify({ IDEAS, WISHED })};
console.log(JSON.stringify({ is_error: false, subtype: 'success', total_cost_usd: 0.05, structured_output: ideas ? (brief.includes('invoices, please') ? P.WISHED : P.IDEAS) : { answers: [], rules: [] } }));`);
chmodSync(join(work, 'bin/claude'), 0o755);
const asks = () => (existsSync(join(work, 'asked.txt')) ? readFileSync(join(work, 'asked.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

let now, eye, lines;
const open = (home, path) => { eye = spawn(exe, ['--window'], { cwd: work, env: { HOME: work, BLOODLINE_HOME: join(work, home), PATH: path }, stdio: ['pipe', 'pipe', 'inherit'] }); lines = createInterface({ input: eye.stdout })[Symbol.asyncIterator](); };
const press = async (what = 'look') => { eye.stdin.write(what + '\n'); return (now = JSON.parse((await lines.next()).value)); };
const close = () => new Promise((r) => { eye.once('exit', r); eye.stdin.end(); });
const asked = async (title) => {
  for (const end = Date.now() + 25000; ; ) {
    const f = (await press()).form;
    if (f) { assert.match(f.title, title, JSON.stringify(now, null, 1)); return f; }
    assert(!now.ended && Date.now() < end, JSON.stringify(now, null, 1));
    await new Promise((r) => setTimeout(r, 40));
  }
};
const cards = (f) => f.options.map((o) => o.note.split('\n')[0]);

try {
  open('home', join(work, 'bin'));
  await press('begin');
  const apps = await asked(/I found \d+ app/);
  assert.deepEqual(apps.options.map((o) => o.name).sort(), ['caldaservice', 'fatturaufficio', 'storefront', 'warehouse']);
  assert(now.step === 'apps' && now.found.length === 4 && /1 other project has no records/.test(apps.note));
  const shop = apps.options.find((o) => o.name === 'storefront');
  assert(shop.near && shop.place === '~/projects/storefront' && /TypeScript/.test(shop.note) && /order/.test(shop.note), JSON.stringify(shop));
  assert.deepEqual(asks(), []);
  said('at the first launch the apps are found by themselves, and nothing has been sent anywhere');

  await press('say ' + apps.options.filter((o) => o.name !== 'caldaservice').map((o) => o.say).join(' '));
  const which = await asked(/Which AI/);
  assert(which.options[0].name === 'Claude Code' && which.usual === '1' && /goes to Anthropic/.test(which.options[0].note));
  assert.deepEqual(asks(), []);
  await press('say 1');
  const first = await asked(/What I would connect/);
  assert.deepEqual(cards(first), ['Every order becomes a shipment']);
  assert.equal(first.options[0].place, 'Order becomes ShipmentIn  ·  POST /shipments');
  assert(now.said.some((l) => /2 more left out/.test(l)), now.said.join('\n'));
  const [call] = asks();
  assert(call.a.includes(join(work, 'projects/storefront')) && !JSON.stringify(call).includes('caldaservice'));
  said('the AI reads only the apps that were chosen, and an idea that the code doesn\'t bear out isn\'t shown');

  await press('say Drafts of invoices, please');
  assert.deepEqual(cards(await asked(/What I would connect/)), ['Every order gets an invoice draft', 'Every order becomes a shipment']);
  assert.equal(asks().length, 2);
  await press('say 2');
  await asked(/What goes into/);
  assert(now.step === 'values' && now.dir.endsWith('home/storefront-to-warehouse'));
  assert(asks().slice(2).every((x) => !x.ideas));
  said('a wish in one\'s own words comes first; an idea that is taken goes straight to its values');

  await press('leave');
  assert.equal(now.lines.length, 1);
  await press('find');
  assert.deepEqual(cards(await asked(/What I would connect/)), ['Every order gets an invoice draft']);
  assert.equal(asks().filter((x) => x.ideas).length, 2);
  await press('leave');
  assert.equal(now.ideas, 1);
  said('left halfway, the integration is there to go on with; the other idea waits, and costs nothing to see again');
  await close();

  // Another person, without an AI.
  open('other', '');
  await press('begin');
  await press('say ' + (await asked(/I found \d+ app/)).options.map((o) => o.say).join(' '));
  assert.equal((await asked(/Which AI/)).usual, 'none');
  await press('say none');
  const from = await asked(/Where do the records come from/);
  await press('say ' + from.options.find((o) => o.name === 'storefront').say);
  const to = await asked(/Where should they go/);
  assert(!to.options.some((o) => o.name === 'storefront'));
  await press('say ' + to.options.find((o) => o.name === 'warehouse').say);
  await asked(/What should storefront send to warehouse/);
  assert(now.dir.endsWith('other/storefront-to-warehouse'));
  await close();
  said('without an AI the two apps are picked from those that were found');
} finally {
  eye?.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
