// node demo/test-openapi.mjs : connects a shop to services known only by their OpenAPI descriptions, and tests that every record arrives once
// while tokens run out, there are too many requests, the services forget who is signed in and processes are killed, and that no secret leaks.
// The services are stand-ins in one process: parcels (OpenAPI 3.0 in YAML, OAuth 2 as an app), notes (3.1 in JSON, OAuth 2 with a person and
// PKCE) and letters (Swagger 2 in YAML, a form, a key and a signature). A courier, whose code is here, changes parcels back. It needs Node 22.18 or later, a built `bloodline` and `city-check`,
// uses ports 8005, 8006, 8786 and five from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AT = 'http://127.0.0.1:8005';
const PARCELS = `openapi: 3.0.3
info: { title: Parcel service, version: "2.0", description: Sends parcels }
servers:
  - url: ${AT}/v2
security:
  - oauth: [parcels:write]
paths:
  /parcels:
    parameters:
      - $ref: '#/components/parameters/Tenant'
    get:
      operationId: listParcels
      responses:
        '200':
          description: All of them
          content:
            application/json:
              schema: { type: object, properties: { data: { type: array, items: { $ref: '#/components/schemas/Parcel' } } } }
    post:
      operationId: createParcel
      parameters:
        - { name: Idempotency-Key, in: header, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: "#/components/schemas/NewParcel" }
      responses:
        '201':
          description: Made
          content: { application/json: { schema: { $ref: '#/components/schemas/Parcel' } } }
        '429': { description: Too many }
  /parcels/{parcelId}:
    patch:
      operationId: changeParcel
      parameters:
        - { name: parcelId, in: path, required: true, schema: { type: string } }
        - $ref: '#/components/parameters/Tenant'
      requestBody:
        content:
          application/json:
            schema: { $ref: '#/components/schemas/ParcelChange' }
      responses: { '200': { description: Changed } }
components:
  parameters:
    Tenant: { name: X-Tenant, in: header, required: true, description: "Whose parcels these are", schema: { type: string, default: main } }
  securitySchemes:
    oauth:
      type: oauth2
      flows:
        clientCredentials: { tokenUrl: ${AT}/oauth/token, scopes: { "parcels:write": Send parcels } }
  schemas:
    Address:
      type: object
      required: [name, city]
      properties:
        name: { type: string }
        city: { type: string }
        email: { type: string, format: email, nullable: true }
    ParcelBase: &base
      type: object
      properties:
        note:
          type: string
          description: >-
            What the driver should know,
            in a few words
        speed:
          type: string
          enum: [slow, fast]
    NewParcel:
      allOf:
        - $ref: '#/components/schemas/ParcelBase'
        - type: object
          required: [order_number, recipient, speed]
          properties:
            order_number: { type: string }
            recipient: { $ref: '#/components/schemas/Address' }
            lines:
              type: array
              items: { type: object, required: [sku, quantity], properties: { sku: { type: string }, quantity: { type: integer } } }
    ParcelChange: *base
    Parcel:
      allOf:
        - $ref: '#/components/schemas/NewParcel'
        - type: object
          properties: { id: { type: string, readOnly: true }, status: { type: string } }
`;
const NOTES = JSON.stringify({
  openapi: '3.1.0', info: { title: 'Notes', version: '1' }, servers: [{ url: '/api' }],
  paths: { '/notes': { post: { operationId: 'addNote', security: [{ person: ['notes'] }], requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: { title: { type: 'string', description: 'The number of the order' }, body: { type: ['string', 'null'] } } } } } }, responses: { 201: { description: 'ok' } } } } },
  components: { securitySchemes: { person: { type: 'oauth2', flows: { authorizationCode: { authorizationUrl: '/authorize', tokenUrl: '/oauth/token', scopes: { notes: 'Write notes', offline_access: 'Stay signed in' } } } } } },
});
const LETTERS = `swagger: "2.0"
info: {title: Letters, version: "1"}
host: 127.0.0.1:8005
basePath: /post
schemes: [http]
consumes: [application/x-www-form-urlencoded]
securityDefinitions:
  key: {type: apiKey, in: header, name: X-Key}
  signed: {type: apiKey, in: header, name: X-Signature, description: The HMAC of what is sent}
security: [{key: [], signed: []}]
paths:
  /letters:
    post:
      operationId: sendLetter
      parameters:
        - {name: number, in: formData, type: string, required: true, description: The order number}
        - {name: city, in: formData, type: string, required: true}
      responses:
        201: {description: Sent}
`;

const FILES = {
  'shop/orders.ts': `import { appendFileSync } from 'node:fs';
import { clean } from './names.ts';

export interface Customer { name: string; city: string; email: string | null }
export interface Line { sku: string; quantity: number }
export interface Order {
  id: string;
  number: string;
  customer: Customer;
  lines: Line[];
  speed: 'slow' | 'fast';
  note: string;
}

const all = new Map<string, Order>();
const orders = {
  async save(o: Order): Promise<Order> { all.set(o.id, o); appendFileSync('orders.jsonl', JSON.stringify(o) + '\\n'); return o; },
  async findOne(id: string): Promise<Order> { return structuredClone(all.get(id)!); },
};

export async function placeOrder(dto: Order): Promise<Order> {
  const order = await orders.save({ ...dto, note: clean(dto.note) });
  return order;
}

export async function setNote(id: string, note: string): Promise<Order> {
  const order = await orders.findOne(id);
  order.note = clean(note);
  await orders.save(order);
  return order;
}

for (const line of process.argv.slice(2)) {
  const { again, ...order } = JSON.parse(line);
  await placeOrder(order);
  if (again) await setNote(order.id, again);
}
setInterval(() => {}, 1000);
`,
  'shop/names.ts': 'export const clean = (s: string) => s.trim();\n',
  'parcels.yaml': PARCELS, 'notes.json': NOTES, 'letters.yaml': LETTERS,
  // All that it knows is on the disk, so that it can be killed.
  'service.mjs': `import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
const s = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { lasts: 600, epoch: 0, limit: 0, rest: 0, until: 0, slow: 0, early: 0, tooMany: 0, refused: 0, sold: 0, renewed: 0, reused: 0, bad: [], tokens: {}, refresh: {}, looks: 0, lookedEarly: 0, lookUntil: 0, lookedMany: 0, codes: {}, seen: {}, parcels: {}, notes: [], letters: [] };
const keep = () => { writeFileSync('state.new', JSON.stringify(s)); renameSync('state.new', 'state.json'); };
const text = async (req) => { let b = ''; for await (const c of req) b += c; return b; };
const secret = 'client s3cret/+&', id = 'shop client';
const give = (res, more = {}) => { const t = 'at-' + randomBytes(9).toString('hex'); s.tokens[t] = { until: Date.now() + s.lasts * 1000, epoch: s.epoch }; s.sold++; return send(res, 200, { access_token: t, token_type: 'Bearer', expires_in: s.lasts, ...more }); };
const send = (res, status, body, headers = {}) => { keep(); res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const renewable = () => { const r = 'rt-' + randomBytes(9).toString('hex'); s.refresh[r] = true; return r; };
createServer(async (req, res) => {
  const url = new URL(req.url, '${AT}'), body = await text(req), form = new URLSearchParams(body);
  if (url.pathname === '/test') { Object.assign(s, body ? JSON.parse(body) : {}); return send(res, 200, s); }
  if (url.pathname.endsWith('.yaml') || url.pathname.endsWith('.json')) { res.writeHead(200); return res.end(readFileSync('.' + url.pathname)); }
  if (url.pathname === '/moved') { res.writeHead(302, { location: '/parcels.yaml' }); return res.end(); }
  if (url.pathname === '/authorize') {
    const q = url.searchParams, code = 'co-' + randomBytes(9).toString('hex');
    if (q.get('client_id') !== 'person' || q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || q.get('scope') !== 'notes offline_access') s.bad.push('authorize ' + url.search);
    s.codes[code] = { challenge: q.get('code_challenge'), back: q.get('redirect_uri') };
    keep();
    res.writeHead(302, { location: q.get('redirect_uri') + '?' + new URLSearchParams({ code, state: q.get('state') }) });
    return res.end();
  }
  if (url.pathname === '/oauth/token') {
    if (form.get('grant_type') === 'client_credentials') {
      const [who, what] = Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(':').map(decodeURIComponent);
      if (who !== id || what !== secret || form.get('scope') !== 'parcels:write') return send(res, 401, { error: 'invalid_client', error_description: what + ' is wrong' });
      return give(res);
    }
    if (form.get('grant_type') === 'authorization_code') {
      const c = s.codes[form.get('code')];
      delete s.codes[form.get('code')];
      if (!c || c.back !== form.get('redirect_uri') || createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== c.challenge) return send(res, 400, { error: 'invalid_grant' });
      return give(res, { refresh_token: renewable() });
    }
    // Good for one use: a second one means that somebody else has it, and nobody is let in any more.
    const old = form.get('refresh_token');
    if (!s.refresh[old]) { if (old in s.refresh) { s.reused++; s.refresh = {}; } return send(res, 400, { error: 'invalid_grant', error_description: 'sign in again' }); }
    s.refresh[old] = false;
    s.renewed++;
    return give(res, { refresh_token: renewable() });
  }
  const key = req.headers['idempotency-key'] ?? '';
  if (url.pathname === '/post/letters') {
    if (req.headers['x-key'] !== 'letters-key' || req.headers['x-signature'] !== 't=' + (req.headers['x-signature'] ?? '').slice(2, 12) + ',v1=' + createHmac('sha256', 'letters-secret').update((req.headers['x-signature'] ?? '').slice(2, 12) + '.' + body).digest('hex')) { s.bad.push('signature'); return send(res, 401, {}); }
    if (!s.seen[key]) { s.seen[key] = 1; s.letters.push(Object.fromEntries(form)); }
    return send(res, 201, {});
  }
  const t = s.tokens[(req.headers.authorization ?? '').replace('Bearer ', '')];
  if (!t || t.epoch !== s.epoch || t.until < Date.now()) { s.refused++; return send(res, 401, { message: 'the token is no good' }); }
  if (url.pathname === '/v2/customers') {
    if (req.headers['x-tenant'] !== 'main') s.bad.push('no tenant on a lookup');
    if (Date.now() < s.lookUntil) { s.lookedEarly++; return send(res, 429, {}, { 'retry-after': '1' }); }
    if (s.looks > 0 && --s.looks === 0) { s.lookedMany++; s.lookUntil = Date.now() + 2000; return send(res, 429, { message: 'too many lookups' }, { 'retry-after': '2' }); }
    return send(res, 200, { data: [{ email: url.searchParams.get('name').replace(' ', '.') + '@example.com' }] });
  }
  if (Date.now() < s.until) { s.early++; return send(res, 429, { message: 'too soon' }, { 'retry-after': '1' }); }
  if (s.limit > 0 && --s.limit === 0) { s.tooMany++; s.until = Date.now() + s.rest * 1000; s.limit = s.again ?? 0; return send(res, 429, { message: 'slow down' }, { 'retry-after': String(s.rest) }); }
  if (s.slow) await new Promise((r) => setTimeout(r, s.slow));
  if (req.method === 'GET') return send(res, 200, { data: Object.entries(s.parcels).map(([id, p]) => ({ ...p, id, status: 'new' })) });
  const data = JSON.parse(body);
  if (url.pathname === '/api/notes') { if (!s.seen[key]) { s.seen[key] = 1; s.notes.push(data); } return send(res, 201, {}); }
  if (req.headers['x-tenant'] !== 'main') s.bad.push('no tenant');
  if (req.method === 'POST') {
    if (!s.seen[key]) { s.seen[key] = 'p' + (Object.keys(s.parcels).length + 1); s.parcels[s.seen[key]] = data; }
    return send(res, 201, { ...data, id: s.seen[key], status: 'new' });
  }
  const parcel = s.parcels[url.pathname.split('/').pop()];
  if (!parcel) return send(res, 404, { message: 'no such parcel' });
  Object.assign(parcel, data);
  return send(res, 200, parcel);
}).listen(8005, '127.0.0.1');
`,
  // An app with code, which knows more about a parcel than the service does.
  'courier/trip.ts': `export interface TripIn {
  orderNumber: string;
  city?: string;
}

export interface Trip extends TripIn {
  id: string;
  note?: string;
}
`,
  'courier/web.ts': `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

export type Request<P = unknown, A = unknown, B = unknown> = { params: P; answer?: A; body: B };
const routes: [string, RegExp, (req: any) => Promise<unknown>][] = [];
const add = (verb: string) => (path: string, does: (req: any) => Promise<unknown>) => { routes.push([verb, new RegExp('^' + path.replace(':id', '([^/]+)') + '$'), does]); };
export const app = { post: add('POST') };
export const state: { rows: any[]; seen: Record<string, unknown> } = existsSync('state.json') ? JSON.parse(readFileSync('state.json', 'utf8')) : { rows: [], seen: {} };
export function repository<T extends { id: string }>() {
  return {
    async findById(id: string): Promise<T> { return { ...state.rows.find((r) => r.id === id) }; },
    async save(row: T): Promise<T> { state.rows = [...state.rows.filter((r) => r.id !== row.id), row]; return row; },
  };
}
export const listen = (port: number) => createServer(async (req, res) => {
  let text = '';
  for await (const part of req) text += part;
  if (req.url === '/test') return res.end(JSON.stringify(state));
  const key = req.headers['idempotency-key'] as string;
  for (const [verb, path, does] of routes) {
    const m = path.exec(req.url!);
    if (verb !== req.method || !m) continue;
    const said = key && state.seen[key] || await does({ params: { id: m[1] }, body: text ? JSON.parse(text) : undefined });
    if (key) state.seen[key] = said;
    writeFileSync('state.json', JSON.stringify(state));
    res.writeHead(201, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(said));
  }
  res.writeHead(404);
  res.end();
}).listen(port, '127.0.0.1');
`,
  'courier/server.ts': `import type { Trip, TripIn } from './trip.ts';
import { app, listen, repository, state, type Request } from './web.ts';

const tripsRepository = repository<Trip>();

export interface Response<T> { sent?: T }
export async function addTrip(req: Request<{}, Trip, TripIn>, _res?: Response<Trip>): Promise<Trip> {
  return tripsRepository.save({ ...req.body, id: 'T' + (state.rows.length + 1) });
}

export async function writeNote(id: string, note: string): Promise<Trip> {
  const trip = await tripsRepository.findById(id);
  trip.note = note;
  await tripsRepository.save(trip);
  return trip;
}

app.post('/trips', async (req: Request<{}, Trip, TripIn>, res?: Response<Trip>) => addTrip(req, res));
app.post('/trips/:id/note', async (req: Request) => writeNote((req.params as any).id, (req.body as any).note));
const PORT = 8006;
listen(PORT);
`,
};

const here = dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32' ? '.exe' : '', work = mkdtempSync(join(tmpdir(), 'bloodline-openapi-'));
const exe = join(here, '..', 'bloodline' + win), window = join(here, '..', 'city-check' + win), running = new Set(), SECRETS = ['s3cret', 'letters-secret', 'letters-key', 'at-', 'rt-', 'co-'];
let log = '';
const run = (cmd, args, cwd = '.') => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { log += cmd === exe ? d : `[${args}] ${d}`; }); running.add(c); return c; };
const stop = (c) => { running.delete(c); return c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); }); };
const until = async (what, test, ms = 40000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error(`never happened: ${what}\n${log}\n${JSON.stringify(await state().catch(() => 'no service'))}`); await wait(50); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = async (now) => (await fetch(AT + '/test', now ? { method: 'POST', body: JSON.stringify(now) } : {})).json();
const contract = (dir) => JSON.parse(readFileSync(join(work, dir, 'contract.json'), 'utf8'));
const status = async (dir) => (await fetch(`http://127.0.0.1:${contract(dir).port}/status`)).json();
const ask = (...args) => { const r = spawnSync(exe, args, { cwd: work, encoding: 'utf8' }); return r.stdout + r.stderr; };
const said = (s) => console.log('ok  ' + s);
const service = () => run(process.execPath, ['service.mjs']);
// Who hears of it when something needs a person.
const heard = [], ear = createServer(async (q, r) => { let t = ''; for await (const x of q) t += x; heard.push(JSON.parse(t)); r.end(); }).listen(0, '127.0.0.1');
const tells = (dir, change = () => {}) => { const c = contract(dir); c.tell = [{ form: 'json', file: 'tell', down: '2s', quiet: '' }]; change(c); writeFileSync(join(work, dir, 'tell'), `http://127.0.0.1:${ear.address().port}/\n`); writeFileSync(join(work, dir, 'contract.json'), JSON.stringify(c)); };
const taken = async (dir, write) => { const n = log.split(`${dir}: contract.json changed`).length; write(); await until('the new contract', () => log.split(`${dir}: contract.json changed`).length > n); };
let made = 0;
/** What the log says of the last `n` orders, try by try. */
const story = (n) => Array.from({ length: n }, (_, i) => ask('log', 'parcels', `o${made - i}`)).join('');
/** Places `n` orders, each with a later change if `again`. */
const order = (n, again) => run(process.execPath, ['--no-warnings', 'orders.ts', ...Array.from({ length: n }, () => { const k = ++made; return JSON.stringify({ id: `o${k}`, number: `N-${k}`, customer: { name: `Customer ${k}`, city: 'Trento', email: null }, lines: [{ sku: `S${k}`, quantity: k }], speed: k % 2 ? 'fast' : 'slow', note: ' ring ', again }); })], 'shop');
/** Answers the questions of `connect` by what they ask, does `on` for what it says meanwhile, and gives back all of it. */
const connect = (args, words, on = () => {}) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', ...args], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
  let all = '', since = 0;
  const limit = setTimeout(() => { c.kill(); fail(new Error(all)); }, 30000);
  c.stdout.on('data', (d) => {
    all += d;
    on(all);
    if (!/[>\]] $/.test(all)) return;
    const question = all.slice(since), known = words.findIndex(([about]) => question.includes(about));
    since = all.length;
    c.stdin.write((known < 0 ? '' : words.splice(known, 1)[0][1]) + '\n');
  });
  c.stderr.on('data', (d) => { all += d; });
  c.on('exit', () => { clearTimeout(limit); words.length ? fail(new Error(`never asked: ${words.map((w) => w[0])}\n${all}`)) : done(all); });
});

try {
  for (const [name, text] of Object.entries(FILES)) { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); }
  let s = service();
  await until('the service', () => state());

  assert.match(ask('scan', AT + '/parcels.yaml'), /9 types, 15 fields, 3 routes\nget \/parcels {2}parcels\.yaml:\d+/);
  assert.match(ask('types', 'parcels.yaml'), /in {2}NewParcel {2}parcels\.yaml:\d+/);
  assert.match(ask('scan', AT + '/moved'), /somewhere else now, at \/parcels\.yaml/);
  assert.match(ask('scan', AT + '/parcels.yaml?api_key=x'), /may be a secret/);
  assert.match(ask('scan', 'http://example.com/openapi.json'), /only https/);
  writeFileSync(join(work, 'bad.yaml'), 'openapi: 3.0.0\npaths: !!map {}\n');
  assert.match(ask('scan', 'bad.yaml'), /bad\.yaml: line 2: a tag/);
  said('a description is read from a file or an address; one that moved, holds a secret or is no YAML I know is refused');

  const first = await connect(['shop', AT + '/parcels.yaml', 'parcels'], [['client id', 'shop client'], ['client secret', 'nonsense'], ['Try another', 'y'], ['client id', 'shop client'], ['client secret', 'client s3cret/+&'], ['should it change there', 'y'], ['Start it now', 'n']]);
  assert.match(first, /Order of shop becomes NewParcel of/);
  assert.match(first, /Each request says X-Tenant: main/);
  assert.match(first, /invalid_client, \*\*\* is wrong/);
  assert.match(first, /Signed in at/);
  assert.match(first, /knows a repeated request by its Idempotency-Key/);
  assert.match(first, /^Done: every new Order of shop goes to/m, first);
  assert(!/want a key|let you in/.test(first), first);
  // Nothing can come back from it, which one line says, and nobody is asked about it.
  assert.equal(first.match(/^Nothing comes back from .*: that needs lines in its code, and of a service there's only a description\.$/gm)?.length, 1, first);
  assert.equal(contract('parcels').back, null);
  let c = contract('parcels');
  assert.deepEqual([c.to.app, c.to.url, c.to.headers, c.to.auth], [AT + '/parcels.yaml', AT + '/v2/parcels', ['X-Tenant: main'], 'Authorization: Bearer {key}']);
  assert.deepEqual(c.to.login, { url: AT + '/oauth/token', send: '', token: '', kind: 'client_credentials', scope: 'parcels:write' });
  assert.deepEqual([c.to.change.method, c.to.change.url], ['PATCH', AT + '/v2/parcels/{@id}']);
  assert.equal(readFileSync(join(work, 'parcels/to/parcels.yaml'), 'utf8'), PARCELS);
  if (!win) for (const f of ['key', 'tokens']) assert.equal(statSync(join(work, 'parcels', f)).mode & 0o777, 0o600);
  said('connected to a service by its address: the header, the kind of sign-in and the rights come from the description, only the id and the secret are asked, and a wrong one is said at once');

  let b = run(exe, ['run', 'parcels']);
  await until('bloodline', () => status('parcels'));
  const arrived = async () => { const { parcels, bad } = await state(); assert.deepEqual(bad, []); const have = Object.values(parcels).map((p) => p.order_number); assert.equal(new Set(have).size, have.length); return have.length === made; };
  let { sold } = await state({ epoch: 1 });
  order(20);
  await until('20 parcels', arrived);
  assert.equal((await state()).sold, sold + 1);
  assert.deepEqual((await state()).parcels.p1.recipient, { name: (await state()).parcels.p1.recipient.name, city: 'Trento' });
  said('the service forgets its tokens: 20 orders at once, one new sign-in, none stopped');

  let { refused } = await state({ epoch: 2, lasts: 3 });
  order(1);
  await until('a short token', arrived);
  for (let i = 0; i < 2; i++) { await wait(3200); order(1); await until('the next', arrived); }
  assert.equal((await state()).refused, refused + 1);
  said('tokens of 3 seconds: a new one each time before it runs out');

  await state({ lasts: 600, limit: 4, rest: 3, again: 6, slow: 20 });
  order(12);
  await until('too many', async () => (await state()).tooMany > 0);
  await until('12 more', arrived);
  let now = await state({ limit: 0, again: 0 });
  // Those that were on their way when the first was told may still come: never more than go at once.
  assert(now.tooMany >= 2 && now.early <= 7 * now.tooMany, JSON.stringify([now.tooMany, now.early]));
  assert((await status('parcels')).latest.every((e) => e.tries <= 1), JSON.stringify((await status('parcels')).latest));
  said(`too many requests, ${now.tooMany} times: everybody waits for as long as Retry-After says, and no order spends a try`);

  assert.match(story(12), /it goes again[^\n]*: too many requests/);

  // A value that the service itself is asked for first: with the same token and header, and with the same patience.
  await taken('parcels', () => tells('parcels', (c) => {
    c.lookup = [{ name: 'who', url: AT + '/v2/customers?name={customer.name}', take: 'data[]', missing: 'stop' }];
    c.fields = c.fields.map((r) => r.to === 'recipient.email' ? { ...r, status: 'ok', from: ['@who.email'], steps: [] } : r);
  }));
  await state({ slow: 0, looks: 4 });
  order(10);
  await until('those looked up', arrived);
  now = await state();
  assert(now.lookedMany === 1 && now.lookedEarly <= 7, JSON.stringify([now.lookedMany, now.lookedEarly]));
  assert.equal(Object.values(now.parcels).filter((p) => p.recipient.email === p.recipient.name.replace(' ', '.') + '@example.com').length, 10);
  await until('nothing waits', async () => (await status('parcels')).counts.pending === 0);
  assert((await status('parcels')).latest.every((e) => e.tries <= 1));
  assert.match(story(10), /it goes again[^\n]*: lookup who: too many requests/);
  said('a lookup at the service goes with its token and its header; too many of them let everybody wait too, and spend no try');

  // A wait is no outage, but one that lasts is told, and is well again after it. Told to stop meanwhile, Bloodline doesn't wait for its end.
  // The wait for the lookups may have lasted just long enough to be told: then that has to be over first, or this one is no news. Bloodline looks every second.
  await wait(1200);
  await until('nothing is left of the wait before', () => { const n = (state) => heard.filter((h) => h.integration === 'parcels' && h.what === 'unreachable' && h.state === state).length; return n('trouble') === n('well'); });
  heard.length = 0;
  await state({ limit: 1, rest: 6, again: 0 });
  order(1);
  await until('it waits', async () => (await state()).tooMany > now.tooMany);
  await wait(300);
  const its = `http://127.0.0.1:${contract('parcels').port}`;
  assert.equal((await fetch(its + '/ready')).status, 200);
  assert.match(await (await fetch(its + '/metrics')).text(), /^bloodline_destination_reachable\{integration="parcels"\} 1$/m);
  const away = await until('somebody hears of it', () => heard.find((h) => h.what === 'unreachable' && h.state === 'trouble'));
  assert.match(away.text, /hasn't taken anything for .* \(too many requests\)\. 1 event waits/);
  await until('well again', () => heard.find((h) => h.what === 'unreachable' && h.state === 'well'));
  await until('the parcel', arrived);
  if (!win) {
    await state({ limit: 1, rest: 20 });
    order(1);
    await until('it waits again', async () => (await state()).limit === 0);
    await wait(300);
    const from = Date.now();
    assert.equal(await new Promise((r) => { b.once('exit', r); b.kill('SIGTERM'); }), 0);
    running.delete(b);
    assert(Date.now() - from < 3000);
    await state({ until: 0 });
    b = run(exe, ['run', 'parcels']);
    await until('the one that waited', arrived);
  }
  said('one that waits long enough is told to somebody, and once more when it goes on; told to stop, Bloodline ends at once and the order goes at the next start');

  // The first version again, with the header and the sign-in that it had.
  await until('nothing waits', async () => (await status('parcels')).counts.pending === 0);
  await taken('parcels', () => assert.match(ask('restore', 'parcels', '1', '--yes'), /lookup: gone[^]*recipient\.email: customer\.email, it was @who\.email[^]*Done/));
  c = contract('parcels');
  assert.deepEqual([c.to.headers, c.to.login.kind, c.lookup ?? []], [['X-Tenant: main'], 'client_credentials', []]);
  order(1);
  await until('by the first version', arrived);
  assert.equal(Object.values((await state()).parcels).at(-1).recipient.email ?? null, null);
  said('a version put back brings its header and its sign-in along');

  await state({ slow: 60 });
  order(20, 'leave it with the neighbour');
  await until('some are there', async () => Object.keys((await state()).parcels).length > made - 16);
  await stop(b);
  b = run(exe, ['run', 'parcels']);
  await wait(300);
  await stop(s);
  await wait(500);
  s = service();
  await until('the rest', arrived);
  await until('their changes', async () => Object.values((await state()).parcels).filter((p) => p.note === 'leave it with the neighbour').length === 20);
  await until('nothing waits', async () => (await status('parcels')).counts.pending === 0);
  assert.equal((await status('parcels')).counts.failed, 0);
  said('bloodline and the service killed on the way: 20 orders and their 20 changes arrived, each once');

  assert.match(ask('check', 'parcels'), /0 breaks/);
  writeFileSync(join(work, 'parcels.yaml'), PARCELS.replace('enum: [slow, fast]', 'enum: [slow, express]').replace('required: [name, city]', 'required: [name, city, zip]').replace('city: { type: string }', 'city: { type: string }\n        zip: { type: string }').replace('operationId: createParcel', 'operationId: createParcel\n      deprecated: true'));
  const news = ask('check', 'parcels');
  assert.match(news, /! to recipient\.zip is new and required/);
  assert.match(news, /\? to speed can't be fast any more, and it's sent as speed has it/);
  assert.match(news, /\? to POST \/v2\/parcels is to go away/);
  assert.match(news, /\+ to speed can also be express/);
  writeFileSync(join(work, 'parcels.yaml'), PARCELS.replace('/parcels:', '/shipments:'));
  assert.match(ask('check', 'parcels'), /! to POST \/v2\/parcels isn't in the description any more/);
  writeFileSync(join(work, 'parcels.yaml'), PARCELS + '# newer\n');
  assert.match(ask('check', 'parcels', '--accept'), /accepted/);
  assert(readFileSync(join(work, 'parcels/to/parcels.yaml'), 'utf8').endsWith('# newer\n'));
  said('check compares the service with the copy: a value that is required now, a choice that is gone, a request that goes away');

  // The test is the person's browser: it opens the address and goes where the service sends it.
  let opened = false;
  await state({ lasts: 3 });
  const second = await connect(['shop', AT + '/notes.json', 'notes'], [['client id', 'person'], ['client secret', ''], ['Start it now', 'n']], (all) => {
    const page = /\n {2}(http:\/\/127\.0\.0\.1:8005\/authorize\?\S+)\n/.exec(all);
    if (page && !opened) { opened = true; fetch('http://127.0.0.1:8786/callback?code=stolen&state=guessed').then((r) => { assert.equal(r.status, 400); return fetch(page[1]); }).then(async (r) => assert.match(await r.text(), /You can close this page/)); }
  });
  assert.match(second, /with http:\/\/127\.0\.0\.1:8786\/callback as the address to come back to/);
  assert.match(second, /Signed in at/, second);
  c = contract('notes');
  assert.deepEqual([c.to.url, c.to.login.kind, c.to.login.start, c.to.login.scope], [AT + '/api/notes', 'authorization_code', AT + '/authorize', 'notes offline_access']);
  if (!win) assert.equal(statSync(join(work, 'notes/tokens')).mode & 0o777, 0o600);
  await stop(b);
  b = run(exe, ['run', 'parcels', 'notes']);
  await until('both', async () => (await status('parcels')) && status('notes'));
  const noted = made, notes = async () => { const { notes, reused, bad } = await state(); assert.deepEqual([reused, bad], [0, []]); return notes.length === made - noted; };
  for (let i = 0; i < 3; i++) { order(8); await until('notes', notes); if (i === 1) { await stop(b); b = run(exe, ['run', 'parcels', 'notes']); } await wait(3200); }
  now = await state();
  assert(now.renewed >= 2, JSON.stringify(now));
  said(`a person says yes in the browser once: ${now.renewed} renewals since, by one task at a time and across a restart, each refresh token used once`);

  // The service takes it back.
  await taken('notes', () => tells('notes'));
  heard.length = 0;
  await state({ refresh: {}, epoch: 3 });
  order(1);
  await until('it stops', async () => (await status('notes')).counts.failed === 1);
  assert.match(ask('status', 'notes'), /invalid_grant, sign in again\. .*in the browser: run `bloodline connect/);
  const alone = await until('somebody hears that a person is needed', () => heard.find((h) => h.integration === 'notes' && h.what === 'stopped'));
  assert.match(alone.text, /1 event has stopped and needs you\. The last one: not signed in: a person has to sign in again\./);
  assert(!/invalid_grant/.test(JSON.stringify(heard)));
  opened = false;
  await connect(['shop', AT + '/notes.json', 'notes'], [['Start it now', 'n']], (all) => { const page = /\n {2}(http:\S+authorize\S+)\n/.exec(all); if (page && !opened) { opened = true; fetch(page[1]); } });
  ask('retry', 'notes');
  await until('the note', notes);
  said('when the service takes the yes back, somebody is told and status says what to do; the same command signs in again, and the note arrives');

  const third = await connect(['shop', 'letters.yaml', 'letters'], [['key for X-Key', 'letters-key'], ['How are requests signed', 'X-Signature: t={time},v1={hex time.body}'], ['sign requests with', 'letters-secret'], ['Start it now', 'n']]);
  assert.match(third, /may be made twice/);
  c = contract('letters');
  assert.deepEqual([c.to.auth, c.to.body, c.to.sign], ['X-Key: {key}', 'form', 'X-Signature: t={time},v1={hex time.body}']);
  await stop(b);
  b = run(exe, ['run', 'parcels', 'notes', 'letters']);
  await until('all three', async () => (await status('notes')) && status('letters'));
  order(3);
  await until('letters', async () => { const { letters, bad } = await state(); assert.deepEqual(bad, []); return letters.length === 3 && letters.every((l) => l.city === 'Trento' && l.number.startsWith('N-')); });
  await until('the others', async () => (await notes()) && arrived());
  said('Swagger 2: a form, with a key in one header and a signature of the time and the body in another');

  // From one service to another: neither has code here, and nobody puts a line anywhere.
  const fourth = await connect([AT + '/parcels.yaml', 'letters.yaml', 'stamps'], [['The order number', 'order_number'], ['key for X-Key', 'letters-key'], ['How are requests signed', 'X-Signature: t={time},v1={hex time.body}'], ['sign requests with', 'letters-secret'], ['How often', '1s'], ['client id', 'shop client'], ['client secret', 'client s3cret/+&'], ['already go too', 'n'], ['Start it now', 'n']]);
  assert.match(fourth, /GET \/parcels {2}\(parcels\.yaml:\d+\): the records are in data, id tells them apart/);
  c = contract('stamps');
  assert.deepEqual([c.start.by, c.start.url, c.start.items, c.from.headers, c.from.login.kind], ['poll', AT + '/v2/parcels', 'data', ['X-Tenant: main'], 'client_credentials']);
  if (!win) for (const f of ['key', 'tokens']) assert.equal(statSync(join(work, 'stamps/from', f)).mode & 0o777, 0o600);
  await stop(b);
  b = run(exe, ['run', 'parcels', 'notes', 'letters', 'stamps']);
  await until('the first look', () => log.includes('were at ' + AT + '/v2/parcels already'));
  await state({ epoch: 4 });
  order(2);
  // Each order is a letter by itself, and one more when it has become a parcel.
  await until('letters about parcels', async () => { const { letters, bad } = await state(); assert.deepEqual(bad, []); return letters.length === 3 + 4 && letters.filter((l) => l.number === `N-${made}`).length === 2; });
  said('from a service to a service: its list is read with a token of its own, also after it forgets who is signed in, and what is new there arrives once');

  // A service and an app with code: what the courier writes on a trip goes back into the service's parcel, as somebody who signed in there.
  const fifth = await connect([AT + '/parcels.yaml', 'courier', 'trips'], [['How often', '1s'], ['client id', 'shop client'], ['client secret', 'client s3cret/+&'], ['already go too', 'n'], ['should its Parcel', 'y'], ['client id', 'shop client'], ['client secret', 'client s3cret/+&'], ['Start it now', 'n']]);
  assert.match(fifth, /can take changes back, at PATCH \/parcels\/\{@key\}/, fifth);
  c = contract('trips');
  assert.deepEqual([c.back.method, c.back.url, c.back.headers, c.back.login?.kind, c.back.fields.filter((r) => r.status === 'ok').map((r) => r.to)], ['PATCH', AT + '/v2/parcels/{@key}', ['X-Tenant: main'], 'client_credentials', ['note']], fifth);
  if (!win) for (const f of ['key', 'tokens']) assert.equal(statSync(join(work, 'trips/back', f)).mode & 0o777, 0o600);
  assert.match(ask('check', 'trips'), /0 breaks/);
  const courier = run(process.execPath, ['--no-warnings', 'server.ts'], 'courier'), trips = async () => (await (await fetch('http://127.0.0.1:8006/test')).json()).rows;
  await until('the courier', trips);
  await stop(b);
  const looks = log.split('were at ' + AT + '/v2/parcels already').length;
  b = run(exe, ['run', 'parcels', 'notes', 'letters', 'stamps', 'trips']);
  await until('the first look', () => log.split('were at ' + AT + '/v2/parcels already').length > looks);
  order(1);
  const trip = await until('a trip', async () => (await trips()).find((t) => t.orderNumber === `N-${made}`));
  const writes = (note) => fetch(`http://127.0.0.1:8006/trips/${trip.id}/note`, { method: 'POST', body: JSON.stringify({ note }) });
  const noteOf = async () => { const { parcels, bad } = await state(); assert.deepEqual(bad, []); return Object.values(parcels).find((p) => p.order_number === trip.orderNumber).note; };
  await state({ epoch: 5 });
  await writes('Left at the door');
  await until('it comes back', async () => await noteOf() === 'Left at the door');
  const { tooMany } = await state({ limit: 1, rest: 2, again: 0 });
  await writes('Back at four');
  await until('it comes back later', async () => await noteOf() === 'Back at four');
  assert.equal((await state()).tooMany, tooMany + 1);
  await until('nothing waits', async () => { const t = await status('trips'); return t.counts.pending + t.back.counts.pending === 0; });
  assert.deepEqual([(await status('trips')).counts, (await status('trips')).back.counts], [{ pending: 0, sent: 1, failed: 0 }, { pending: 0, sent: 2, failed: 0 }]);
  said('from a service to an app and back: what changes in the app changes the parcel, with a sign-in of its own, also after the service forgets it and asks to wait');

  // Another way back, and then the one before it.
  await taken('trips', () => { const c = contract('trips'); c.back.fields = c.back.fields.map((r) => r.to === 'note' ? { ...r, steps: [{ op: 'upper' }] } : r); writeFileSync(join(work, 'trips/contract.json'), JSON.stringify(c)); });
  await writes('Third floor');
  await until('by the new rules', async () => await noteOf() === 'THIRD FLOOR');
  await taken('trips', () => assert.match(ask('restore', 'trips', '1', '--yes'), /note on the way back: note, it was .*[^]*Done/));
  await writes('Second floor');
  await until('by the rules put back', async () => await noteOf() === 'Second floor');
  assert.equal((await status('trips')).back.counts.failed, 0);
  await stop(courier);
  said('a version with another way back is put back while it runs: the next change comes back by its rules');

  // What the window does with the address of a service, up to the first question.
  const eye = spawn(window, ['--window'], { cwd: work, env: { ...process.env, BLOODLINE_HOME: join(work, 'home'), PATH: '' } });
  running.add(eye);
  let lines = '', shown;
  eye.stdout.on('data', (d) => { lines += d; });
  const press = async (text) => { lines = ''; eye.stdin.write(text + '\n'); await until('the window', () => lines.endsWith('\n'), 5000); return (shown = JSON.parse(lines.trim().split('\n').pop())); };
  await press('new');
  await press(`box 0 ${work}/shop`);
  await press('box 1 http://example.com/openapi.json');
  assert.match((await press('go')).hint, /only https/);
  await press(`box 1 ${AT}/parcels.yaml`);
  await press('go');
  await until('a question', async () => (await press('look')).form);
  assert.match(shown.form.title, /AI should help/);
  await press('say none');
  await until('the next', async () => (await press('look')).form && !/AI/.test(shown.form.title));
  assert.match(shown.form.title, /What (should shop send|does Order become)|^What goes into/);
  assert(readdirSync(join(work, 'home')).some((f) => existsSync(join(work, 'home', f, 'to/parcels.yaml'))));
  await stop(eye);
  said('the window takes the address of a description where it asks for a folder');

  await stop(b);
  const leaks = ['parcels', 'notes', 'letters', 'stamps', 'trips'].flatMap((d) => readdirSync(join(work, d), { recursive: true }).filter((f) => !/(^|[\\/])(key|tokens)$/.test(f) && !/^(to|from)$/.test(f.split(/[\\/]/)[0]) && statSync(join(work, d, f)).isFile()).map((f) => join(d, f))).filter((f) => { const t = readFileSync(join(work, f)); return SECRETS.some((x) => new RegExp(`(^|[^a-z])${x}`).test(t.toString('latin1'))); });
  assert.deepEqual(leaks, []);
  assert(!SECRETS.some((x) => new RegExp(`(^|[^a-z])${x}`).test(log)), log);
  for (const d of ['parcels', 'notes', 'letters']) assert.match(readFileSync(join(work, d, '.gitignore'), 'utf8'), /^key\ntokens\*$/m);
  said(`${made} orders, each once at every service it was meant for; no key, code or token in a contract, a queue or the log`);
} finally {
  ear.close();
  ear.closeAllConnections();
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
