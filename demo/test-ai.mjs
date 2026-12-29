// node demo/test-ai.mjs : the three ways to have an AI help, each played by a stand-in, so that it costs nothing and needs no account:
// a server that answers like Claude's, and programs called codex and claude. Two small apps, one of which checks its body by hand, so that
// only the AI can read it. Uses no fixed port; at the end it deletes the copies. First: blood build bloodline.main. Not on Windows, where
// a script can't stand in for a program.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'bloodline'), work = realpathSync(mkdtempSync(join(tmpdir(), 'bloodline-ai-')));
const file = (name, text) => { mkdirSync(dirname(join(work, name)), { recursive: true }); writeFileSync(join(work, name), text); };
const said = (s) => console.log('ok  ' + s);

file('shop/src/sales.ts', `export interface Sale {
  id: string;
  /** Printed on the receipt */
  code: string;
  email: string;
  totalCents: number;
}
export async function createSale(sale: Sale): Promise<Sale> {
  await save(sale);
  return sale;
}
`);
file('shop/.env', 'SECRET_OF_THE_SHOP=hush\n');
file('desk/server.js', `app.post('/api/tickets', (req, res) => {
  const { subject, requester } = req.body;
  if (!subject) return res.status(400).end();
  tickets.push({ subject, mail: requester.email, level: req.body.level ?? 'low' });
  res.status(201).end();
});
`);

const at = (path, kind, line, quote, more = {}) => ({ path, kind, optional: false, choices: [], file: 'server.js', line, quote, ...more });
const SCOUTED = {
  from: { name: 'Sale', file: 'src/sales.ts', line: 1, quote: 'export interface Sale {', fields: [] },
  to: { name: 'CreateTicket', file: 'server.js', line: 2, quote: 'const { subject, requester } = req.body;', fields: [
    at('subject', 'text', 2, 'const { subject, requester } = req.body;'),
    at('requester.email', 'text', 4, 'mail: requester.email'),
    at('level', 'choice', 4, "level: req.body.level ?? 'low'", { optional: true, choices: ['low', 'high'] }),
    at('invented', 'text', 3, 'const invented = 1;'),
  ] },
  route: { method: 'POST', path: '/api/tickets', file: 'server.js', line: 1, quote: "app.post('/api/tickets', (req, res) => {" },
  why: 'Every sale opens a ticket.',
};
const rule = (to, from, steps = []) => ({ to, from, steps, why: 'as the code shows' });
const PLANNED = { rules: [rule('subject', ['code']), rule('requester.email', ['email']), rule('level', [], [{ op: 'const', arg: '"low"', cases: [] }])], route: { method: 'POST', path: '/api/tickets' }, emit: { file: 'src/sales.ts', line: 8, quote: 'await save(sale);', record: 'sale', key: 'sale.id' } };
const answerFor = (schema) => (schema.includes('"route"') ? (schema.includes('"rules"') ? PLANNED : SCOUTED) : { answers: [] });

/** What `bloodline connect` says when each question gets the next of `answers`. */
const connect = (name, agent, env, answers, args = []) => new Promise((done) => {
  const run = spawn(exe, ['connect', join(work, 'shop'), join(work, 'desk'), join(work, name), ...agent, ...args], { env: { HOME: work, BLOODLINE_HOME: join(work, 'home'), ...env } });
  let all = '', left = answers.join('\n') + '\n';
  run.stdout.on('data', (d) => { all += d; });
  run.stderr.on('data', (d) => { all += d; });
  run.on('close', () => done(all));
  run.stdin.end(left);
});
const checkMade = (name, out) => {
  assert(existsSync(join(work, name, 'contract.json')), out);
  const c = JSON.parse(readFileSync(join(work, name, 'contract.json'), 'utf8'));
  assert.equal(c.to.type, 'server.js:CreateTicket', out);
  assert.equal(c.to.url, 'http://127.0.0.1:9/api/tickets', out);
  assert.deepEqual(c.fields.map((f) => [f.to, f.status, f.required]), [['subject', 'ok', true], ['requester.email', 'ok', true], ['level', 'ok', false]], out);
  assert.match(out, /Sale of shop becomes CreateTicket of desk, at POST \/api\/tickets {2}\(server\.js:1\)\./);
  assert.match(out, /found these values in its code: subject, requester\.email, level/);
};
// The wish, yes to the proposal, the page of rules, the key, no third app, the lines in the apps, starting it.
const YES = ['Open a ticket for each sale', '', '', '', '', 'n', 'n', 'n'];

try {
  const asked = [];
  let busy = 1;
  const claude = createServer((q, r) => {
    let text = '';
    q.on('data', (d) => { text += d; });
    q.on('end', () => {
      const send = (status, x) => r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(x));
      if (q.headers['x-api-key'] !== 'sk-good') return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      if (q.method === 'GET') return send(200, { id: 'm' });
      if (busy-- > 0) return send(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
      const body = JSON.parse(text);
      asked.push(body);
      assert.equal(q.headers['anthropic-version'], '2026-10-21');
      assert(!('tool_choice' in body) && !('thinking' in body) && body.max_tokens > 0);
      const usage = { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: null };
      if (body.messages.length === 1) return send(200, { stop_reason: 'tool_use', usage, content: [
        { type: 'thinking', thinking: '', signature: 'c2ln+/=' },
        { type: 'tool_use', id: 't1', name: 'search', input: { app: 'to', text: 'req.body|nothing like it' } },
        { type: 'tool_use', id: 't2', name: 'read_file', input: { app: 'from', file: 'src/sales.ts', line: 2 } },
        { type: 'tool_use', id: 't3', name: 'read_file', input: { app: 'from', file: '.env' } },
        { type: 'tool_use', id: 't4', name: 'read_file', input: { app: 'from', file: '../desk/server.js' } },
        { type: 'tool_use', id: 't5', name: 'list_files', input: { app: 'from' } },
      ] });
      send(200, { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(answerFor(JSON.stringify(body.output_config.format.schema))) }] });
    });
  });
  await new Promise((r) => claude.listen(0, '127.0.0.1', r));
  const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}` };

  const out = await connect('by-key', ['--agent', 'api'], { ...env, ANTHROPIC_API_KEY: 'sk-good' }, YES, ['--url', 'http://127.0.0.1:9']);
  checkMade('by-key', out);
  assert.equal(asked.length, 6, out);
  const [, , back] = asked[1].messages, results = back.content;
  assert.deepEqual(asked[1].messages[1].content[0], { type: 'thinking', thinking: '', signature: 'c2ln+/=' });
  assert.deepEqual(results.map((x) => [x.tool_use_id, x.is_error]), [['t1', false], ['t2', false], ['t3', true], ['t4', true], ['t5', false]]);
  assert.match(results[0].content, /^server\.js:2: const \{ subject/);
  assert.match(results[1].content, /^2\t {2}id: string;/);
  assert.equal(results[4].content, 'src/sales.ts');
  assert(!JSON.stringify(asked).includes('hush') && !out.includes('sk-good'));
  assert(asked[0].messages[0].content.includes('Open a ticket for each sale'));
  said('built in: it looks things up in the two apps only, never in .env, and what it finds becomes a contract');

  // What only the AI could read is still compared with the code later.
  const check = () => new Promise((done) => { const c = spawn(exe, ['check', join(work, 'by-key')]); let all = ''; c.stdout.on('data', (d) => { all += d; }); c.stderr.on('data', (d) => { all += d; }); c.on('close', (code) => done([code, all])); });
  assert.equal((await check())[0], 0, (await check())[1]);
  const server = readFileSync(join(work, 'desk/server.js'), 'utf8');
  writeFileSync(join(work, 'desk/server.js'), server.replaceAll('subject', 'title'));
  const [code, all] = await check();
  assert(code === 1 && /subject/.test(all), all);
  writeFileSync(join(work, 'desk/server.js'), server);
  said('a value that it read by itself, and that is gone from the code, is a break like any other');

  const wrong = await connect('no-key', ['--agent', 'api'], { ...env, ANTHROPIC_API_KEY: 'sk-bad' }, ['', '1'], ['--url', 'http://127.0.0.1:9']);
  assert.match(wrong, /Claude doesn't take this key; going on without a proposal/);
  assert.match(wrong, /What should shop send to desk\?/);
  said('with a key that Claude refuses it says so and asks as it does without an AI');

  // Without a key it asks for one, tries it, and keeps only one that works. A program called codex is there so that it asks at all.
  mkdirSync(join(work, 'one'));
  file('one/codex', `#!${process.execPath}\nconsole.log('Not logged in');`);
  chmodSync(join(work, 'one/codex'), 0o755);
  const typed = await connect('typed-key', [], { ...env, PATH: join(work, 'one') }, ['1', '2', 'sk-bad', 'sk-good', ...YES], ['--url', 'http://127.0.0.1:9']);
  checkMade('typed-key', typed);
  assert.match(typed, /Codex\. .*codex login/);
  assert.match(typed, /Claude doesn't take this key/);
  const kept = join(work, 'home/ai/key');
  assert.equal(readFileSync(kept, 'utf8'), 'sk-good\n');
  assert.equal(statSync(kept).mode & 0o777, 0o600);
  assert(!/sk-(good|bad)/.test(typed));
  rmSync(kept);
  rmSync(join(work, 'home/ai/helper'));
  said('a key can be typed in: it is tried first, and kept where only this user can read it');
  claude.close();

  const bin = join(work, 'bin');
  const program = (name, text) => { file(`bin/${name}`, `#!${process.execPath}\n${text}`); chmodSync(join(bin, name), 0o755); };
  const reply = `const { readFileSync, writeFileSync, appendFileSync } = require('fs'); const P = ${JSON.stringify({ SCOUTED, PLANNED })}; const a = process.argv.slice(2);
const answer = (s) => s.includes('"route"') ? (s.includes('"rules"') ? P.PLANNED : P.SCOUTED) : { answers: [] };\n`;
  program('codex', `${reply}
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
appendFileSync(${JSON.stringify(join(work, 'codex.txt'))}, JSON.stringify(a) + '\\n');
writeFileSync(a[a.indexOf('-o') + 1], JSON.stringify(answer(readFileSync(a[a.indexOf('--output-schema') + 1], 'utf8'))));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 900, output_tokens: 100 } }));`);
  const byCodex = await connect('by-codex', [], { PATH: bin }, ['1', ...YES], ['--url', 'http://127.0.0.1:9']);
  checkMade('by-codex', byCodex);
  assert.match(byCodex, /1 {2}Codex\. .*OpenAI/);
  assert.match(byCodex, /agent: 1000 tokens/);
  const calls = readFileSync(join(work, 'codex.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(calls.length, 3);
  for (const c of calls) {
    assert.equal(c[0], 'exec');
    for (const must of ['--ephemeral', '--ignore-user-config', '--ignore-rules', 'default_permissions="bloodline"', 'permissions.bloodline.network={enabled=false}']) assert(c.includes(must), must);
    const reads = c.find((x) => x.startsWith('permissions.bloodline.filesystem='));
    assert(reads.includes(`"${join(work, 'shop')}"="read"`) && reads.includes(`"${join(work, 'desk')}"="read"`) && !reads.includes('write'));
  }
  assert.equal(readFileSync(join(work, 'home/ai/helper'), 'utf8').trim(), 'codex');
  said('Codex: offered because it is there, asked for reading only, and remembered');

  program('claude', `${reply}
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true }, null, 2)); process.exit(0); }
if (!a.includes('--restricted') || a[a.indexOf('--tools') + 1] !== 'Read,Grep,Glob') process.exit(9);
console.log(JSON.stringify({ is_error: false, subtype: 'success', total_cost_usd: 0.05, structured_output: answer(a[a.indexOf('--json-schema') + 1]) }));`);
  const byClaude = await connect('by-claude', [], { PATH: bin }, ['1', ...YES], ['--url', 'http://127.0.0.1:9']);
  checkMade('by-claude', byClaude);
  assert.match(byClaude, /Enter for Codex, a number, or none >/);
  assert.equal(readFileSync(join(work, 'home/ai/helper'), 'utf8').trim(), 'claude');
  said('Claude Code: the same, and Enter would have taken the one used last');

  // A no to the proposal: what only the AI read isn't on offer either.
  const no = await connect('by-refusal', ['--agent', 'claude'], { PATH: bin }, ['', 'n', '1', 'ticket'], []);
  assert.match(no, /What does Sale become in desk\?\n {2}nothing found/);
  said('after a no it asks as it does without an AI');

  const none = await connect('by-hand', [], { PATH: bin }, ['none'], []);
  assert.match(none, /What should shop send to desk\?/);
  assert(!none.includes('agent:'));
  assert(!existsSync(join(work, 'home/ai/key')));
  said('without an AI nothing is asked of one');
} finally {
  rmSync(work, { recursive: true, force: true });
}
