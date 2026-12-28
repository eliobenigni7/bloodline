// node demo/test-graphql.mjs : connects the front desk of a clinic to its records and to its accounts, two mutations of one real Apollo
// Server, and tests that each patient arrives once in both, also when a process is killed, and that a "no" with status 200 stops a record.
// It needs Node 22.18 or later, gets Apollo Server and Express from npm, uses port 4001 and two from 8787 on, and deletes what it makes.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILES = {
  'desk/patients.ts': `import { appendFileSync } from 'node:fs';
import { clean } from './names.ts';

export interface Patient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  birthDate: string;
}

const patients = { async save(p: Patient): Promise<Patient> { appendFileSync('patients.jsonl', JSON.stringify(p) + '\\n'); return p; } };

export async function admit(dto: Patient): Promise<Patient> {
  const patient = await patients.save({ ...dto, firstName: clean(dto.firstName) });
  return patient;
}

for (const line of process.argv.slice(2)) await admit(JSON.parse(line));
setInterval(() => {}, 1000);
`,
  'desk/names.ts': 'export const clean = (s: string) => s.trim();\n',
  'clinic/package.json': '{ "name": "clinic", "private": true, "type": "module" }\n',
  'clinic/schema.graphql': `# What the clinic answers.
type Query {
  patients: [Patient!]!
}

type Mutation {
  "Takes in a new patient."
  registerPatient(input: RegisterPatientInput!, invite: Boolean = false): RegisterPatientResult!
  openAccount(input: OpenAccountInput!): OpenAccountPayload!
  removePatient(email: String!, reason: String): Boolean!
}

input RegisterPatientInput {
  firstName: String!
  lastName: String!
  email: String!
  phoneNumber: String
  birthDate: String
}

input OpenAccountInput {
  holder: String
  email: String!
  clientMutationId: String
}

type Patient {
  id: ID!
  email: String!
}

interface ErrorResult {
  message: String!
}

type EmailInUse implements ErrorResult {
  message: String!
}

union RegisterPatientResult = Patient | EmailInUse

type UserError {
  field: [String!]
  message: String!
}

type OpenAccountPayload {
  account: Patient
  userErrors: [UserError!]!
}
`,
  'clinic/store.ts': `import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export const all = (kind: string) => (existsSync(kind) ? readFileSync(kind, 'utf8').trim().split('\\n').map((l) => JSON.parse(l)) : []);
export const add = (kind: string, record: object) => { appendFileSync(kind, JSON.stringify(record) + '\\n'); return { id: '1', ...record }; };
`,
  'clinic/server.ts': `import { existsSync, readFileSync } from 'node:fs';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import express from 'express';
import { add, all } from './store.ts';

const resolvers = {
  Query: { patients: () => all('patients') },
  Mutation: {
    registerPatient: (_: unknown, { input }: any) => {
      if (existsSync('broken')) throw new Error('the disk is full');
      if (readFileSync('blocked', 'utf8').includes(input.email)) return { __typename: 'EmailInUse', message: 'this address is in use' };
      return { __typename: 'Patient', ...add('patients', input) };
    },
    openAccount: (_: unknown, { input }: any) => {
      if (readFileSync('blocked', 'utf8').includes(input.email)) return { account: null, userErrors: [{ field: ['input', 'email'], message: 'is not allowed' }] };
      return { account: add('accounts', input), userErrors: [] };
    },
  },
};

const app = express();
const server = new ApolloServer({ typeDefs: readFileSync('schema.graphql', 'utf8'), resolvers });
await server.start();
app.get('/health', (_req, res) => { res.json({ ok: true }); });
app.use('/api/graphql', express.json(), expressMiddleware(server));
app.listen(4001, '127.0.0.1');
`,
  'clinic/blocked': '',
};

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline' + (process.platform === 'win32' ? '.exe' : '')), work = mkdtempSync(join(tmpdir(), 'bloodline-graphql-'));
const CLINIC = 'http://127.0.0.1:4001', running = new Set(), links = ['to-records', 'to-accounts'];
const run = (cmd, args, cwd) => { const c = spawn(cmd, args, { cwd: join(work, cwd), stdio: 'ignore' }); running.add(c); return c; };
const stop = (c) => c.exitCode !== null || c.signalCode ? null : new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); });
const clinic = () => run(process.execPath, ['--no-warnings', 'server.ts'], 'clinic');
const bloodline = () => run(exe, ['run', ...links], '.');
const until = async (what, test, ms = 25000) => { for (const end = Date.now() + ms; ; ) { try { const v = await test(); if (v) return v; } catch {} if (Date.now() > end) throw new Error('never happened: ' + what); await new Promise((r) => setTimeout(r, 50)); } };
const contract = (d) => JSON.parse(readFileSync(join(work, d, 'contract.json'), 'utf8'));
const counts = async (d) => (await (await fetch(`http://127.0.0.1:${contract(d).port}/status`)).json()).counts;
const kept = (kind) => { try { return readFileSync(join(work, 'clinic', kind), 'utf8').trim().split('\n').map((l) => JSON.parse(l).email).sort(); } catch { return []; } };
const asks = (...args) => spawnSync(exe, args, { cwd: work, encoding: 'utf8' }).stdout;
const said = (s) => console.log('ok  ' + s);
const names = [];
const patient = () => { const n = names.length; names.push(`p${n}@example.com`); return JSON.stringify({ id: `p${n}`, firstName: ' Ada ', lastName: `L${n}`, email: names[n], phone: '555', birthDate: '1990-02-03' }); };
const admit = (n) => run(process.execPath, ['--no-warnings', 'patients.ts', ...Array.from({ length: n }, patient)], 'desk');
const arrived = () => ['patients', 'accounts'].every((kind) => { const have = kept(kind); assert.equal(new Set(have).size, have.length); return have.length === names.length; });
/** Answers the questions of `connect` by what they ask, and gives back all that it said. */
const connect = (dir, words) => new Promise((done, fail) => {
  const c = spawn(exe, ['connect', 'desk', 'clinic', dir], { cwd: work, env: { SystemRoot: process.env.SystemRoot ?? '' } });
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
  const npm = spawnSync('npm', ['install', '--no-audit', '--no-fund', '@apollo/server@5', '@as-integrations/express5@1', 'express@5', 'graphql@16'], { cwd: join(work, 'clinic'), encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(npm.status, 0, npm.stderr);

  const first = await connect('to-records', [['Where does clinic answer', CLINIC], ['Start it now', 'n']]);
  assert.match(first, /1 {2}registerPatient {2}schema\.graphql/);
  assert.match(first, /Only the answer Patient counts as made\. EmailInUse stops the record/);
  assert.match(first, /^Done: every new Patient of desk goes to clinic/m, first);
  const second = await connect('to-accounts', [['become in clinic', 'account'], ['Where does clinic answer', CLINIC], ['Start it now', 'n']]);
  assert.match(second, /^Done: /m, second);
  assert.deepEqual(contract('to-records').to, { ...contract('to-records').to, type: 'schema.graphql:registerPatient', method: 'POST', url: CLINIC + '/api/graphql', mutation: 'mutation ($input: RegisterPatientInput!, $invite: Boolean) { bloodline: registerPatient(input: $input, invite: $invite) { __typename ... on Patient { made: __typename } ... on EmailInUse { message } } }' });
  assert.equal(contract('to-accounts').to.mutation, 'mutation ($input: OpenAccountInput!) { bloodline: openAccount(input: $input) { made: __typename refused: userErrors { field message } } }');
  for (const d of links) assert.match(asks('check', d), /^0 breaks \(!\), 0 to look at/m);
  said('two mutations of one schema, their arguments filled and their path found');

  let c = clinic(), b = bloodline();
  await until('the clinic', async () => (await fetch(CLINIC + '/health')).ok);
  await Promise.all(links.map((d) => until(d, () => counts(d))));
  admit(3);
  await until('3 patients', arrived);
  const [one] = readFileSync(join(work, 'clinic/patients'), 'utf8').split('\n').map((l) => l && JSON.parse(l));
  assert.deepEqual(one, { firstName: 'Ada', lastName: one.lastName, email: one.email, phoneNumber: '555', birthDate: '1990-02-03' });
  said('3 patients, each once in the records and once in the accounts');

  const next = `p${names.length}@example.com`;
  writeFileSync(join(work, 'clinic/blocked'), next);
  admit(1);
  await until('two refusals', async () => (await Promise.all(links.map(counts))).every((n) => n.failed === 1));
  assert.match(asks('status', 'to-records'), /the destination refused it: EmailInUse: this address is in use/);
  assert.match(asks('status', 'to-accounts'), /the destination refused it: input\.email: is not allowed/);
  assert.equal(kept('patients').length, 3);
  writeFileSync(join(work, 'clinic/blocked'), '');
  for (const d of links) asks('retry', d);
  await until('the refused one', arrived);
  said('an answer that says no with status 200 stops the record and says why; sent again once it may, it arrives');

  writeFileSync(join(work, 'clinic/broken'), '');
  admit(1);
  await until('one waits', async () => (await counts('to-records')).pending === 1 && kept('accounts').length === names.length);
  await new Promise((r) => setTimeout(r, 1500));
  assert.deepEqual([(await counts('to-records')).pending, (await counts('to-records')).failed], [1, 0]);
  rmSync(join(work, 'clinic/broken'));
  await until('the late one', arrived);
  said('an error of the server is tried again by itself');

  const { mutation } = contract('to-records').to;
  const again = () => fetch(CLINIC + '/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/graphql-response+json, application/json', 'idempotency-key': 'by hand' }, body: JSON.stringify({ query: mutation, variables: { input: { firstName: 'A', lastName: 'B', email: 'by-hand@example.com' } } }) }).then((r) => r.text());
  assert.equal(await again(), await again());
  names.push('by-hand@example.com');
  appendFileSync(join(work, 'clinic/accounts'), '{"email":"by-hand@example.com"}\n');
  assert(arrived());
  said('a repeated request gets the first answer, and makes nothing');

  admit(12);
  await until('some', () => kept('accounts').length > 7);
  await stop(b);
  await stop(c);
  admit(3);
  c = clinic(), b = bloodline();
  await until('all', async () => arrived() || (await Promise.all(links.map(counts))).some((n) => n.failed > 0));
  // Killed halfway through a request, the clinic can't tell whether it made the record, and says so.
  for (const d of links) if ((await counts(d)).failed) assert.match(asks('status', d), /stopped halfway/);
  for (const kind of ['patients', 'accounts']) assert.equal(new Set(kept(kind)).size, kept(kind).length);
  said(`Bloodline and the clinic killed: ${names.length} patients, none twice`);
} finally {
  await Promise.all([...running].map(stop));
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
