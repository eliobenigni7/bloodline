// node tests/node-guard.mjs : tests the guard that `bloodline connect` puts into a NestJS, Express or Fastify app, as it stands in
// guard_node.blood, in front of a plain Node server. It needs Node 22.18 or later and no packages, and deletes what it makes.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const LONG = 3 * 1024 * 1024;

/** The app: every request that reaches it is a line in `made`. */
const app = (q, r, made) => {
  const url = new URL(q.url, 'http://x'), count = () => readFileSync(made, 'utf8').split('\n').length - 1;
  let sent = '';
  q.on('data', (d) => { sent += d; }).on('end', () => {
    appendFileSync(made, `${url.pathname}\n`);
    const n = count();
    const does = {
      '/orders': () => { r.setHeader('x-n', n); r.setHeader('set-cookie', ['a=1', 'b=2']); r.statusCode = 201; r.end(JSON.stringify({ n, sent })); },
      '/slow': () => setTimeout(() => r.writeHead(201, { 'content-type': 'application/json', location: `/slow/${n}` }).end(`{"n":${n}}`), 600),
      '/fails': () => { r.statusCode = readFileSync(made, 'utf8').split('/fails').length === 2 ? 500 : 201; r.end(String(n)); },
      '/gzip': () => { r.writeHead(200, 'Fine', { 'content-encoding': 'gzip' }); r.end(gzipSync(`n${n}`)); },
      '/pieces': () => { r.write('a'); r.write(Buffer.from('b'), () => r.write('63', 'hex', () => r.end('d', () => appendFileSync(made, 'ended\n')))); },
      '/empty': () => r.writeHead(204).end(),
      '/long': () => { r.writeHead(200, { 'content-type': 'text/csv' }); for (let i = 0; i < 48; i++) r.write(Buffer.alloc(LONG / 48, 'x')); r.end(); },
      '/events': () => { r.writeHead(200, { 'content-type': 'text/event-stream' }).flushHeaders(); r.write('data: 1\n\n'); setTimeout(() => r.end('data: 2\n\n'), 600); },
      '/twice': () => { r.end('one'); if (!r.writableEnded) r.end('never'); r.end('two'); assert.throws(() => r.setHeader('x', 'y')); },
      '/graphql': () => r.end(sent),
      '/never': () => {},
      '/dies': () => process.exit(1),
    };
    does[url.pathname]();
  });
};

if (process.argv[2] === 'serve') {
  const [guard, folder, made] = process.argv.slice(3);
  const { oncePerKey } = await import(pathToFileURL(guard).href);
  const once = oncePerKey(folder);
  const s = createServer((q, r) => once(q, r, () => app(q, r, made))).listen(0, '127.0.0.1', () => process.send(s.address().port));
} else {
  const here = dirname(fileURLToPath(import.meta.url)), work = mkdtempSync(join(tmpdir(), 'bloodline-guard-'));
  const code = readFileSync(join(here, '..', 'core/connect/guard_node.blood'), 'utf8').replaceAll('\r\n', '\n').split('const ONCE_TS: str = r#"')[1].split('"#\n')[0];
  const guard = join(work, 'once-per-key.ts'), folder = join(work, 'keys'), made = join(work, 'made');
  writeFileSync(guard, code);
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  writeFileSync(made, '');
  const running = new Set();
  const serve = () => new Promise((yes) => { const c = fork(fileURLToPath(import.meta.url), ['serve', guard, folder, made], { execArgv: ['--no-warnings'] }); running.add(c); c.once('message', (port) => yes({ port, stop: () => new Promise((r) => { c.once('exit', r); c.kill('SIGKILL'); running.delete(c); }), gone: new Promise((r) => c.once('exit', r)) })); });
  const send = (to, path, key, { method = 'POST', headers = {}, body = '{"a":1}', until } = {}) => new Promise((yes, no) => {
    const q = request({ port: to.port, host: '127.0.0.1', path, method, headers: { 'content-length': body.length, ...headers, ...(key && { 'idempotency-key': key }) } }, (r) => {
      const parts = [];
      let first;
      r.on('data', (d) => { first ??= performance.now(); parts.push(d); }).on('error', no).on('end', () => yes({ status: r.statusCode, headers: r.headers, body: Buffer.concat(parts), text: Buffer.concat(parts).toString(), held: performance.now() - first }));
    });
    q.on('error', no).end(body);
    if (until) setTimeout(() => q.destroy(), until);
  });
  const times = (path) => readFileSync(made, 'utf8').split('\n').filter((l) => l === path).length;
  const keys = () => existsSync(folder) ? readdirSync(folder).filter((f) => f !== '.gitignore') : [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const same = (a, b) => { const { date, connection, 'keep-alive': _, 'transfer-encoding': __, 'content-length': ___, ...x } = a.headers, y = Object.fromEntries(Object.keys(x).map((k) => [k, b.headers[k]])); assert.deepEqual([b.status, y, b.text], [a.status, x, a.text]); };
  const said = (s) => console.log('ok  ' + s);

  try {
    let one = await serve(), two = await serve();

    for (const [method, key] of [['POST'], ['PUT'], ['GET', 'k'], ['DELETE', 'k']]) for (let i = 0; i < 2; i++) assert.equal((await send(one, '/orders', key, { method })).status, 201);
    assert.equal(times('/orders'), 8);
    assert(!existsSync(folder));
    said('without the header, or with a method that creates nothing, all goes to the app and nothing is written');

    const first = await send(one, '/orders', 'o1');
    assert.equal(JSON.parse(first.text).sent, '{"a":1}');
    assert.equal(first.headers['content-length'], String(first.body.length));
    for (const to of [one, two, one]) same(first, await send(to, '/orders', 'o1'));
    assert.equal(times('/orders'), 9);
    for (const p of ['/orders?x=1', '/orders']) await send(one, p, p.length > 7 ? 'o1' : 'o2');
    assert.equal(times('/orders'), 11);
    said('a repeat gets the same answer from either process, headers and cookies too, and the app sees one request; another key or address is another request');

    const ana = { authorization: 'Bearer ana' }, theirs = await send(one, '/orders', 'o3', { headers: ana });
    assert.notEqual((await send(one, '/orders', 'o3', { headers: { authorization: 'Bearer bob' } })).text, theirs.text);
    assert.notEqual((await send(one, '/orders', 'o3', { headers: { 'x-api-key': 'bob' } })).text, theirs.text);
    same(theirs, await send(two, '/orders', 'o3', { headers: { ...ana, 'user-agent': 'x' } }));
    assert(!keys().some((f) => readFileSync(join(folder, f), 'utf8').includes('ana')));
    said('nobody gets the answer to somebody else, and no credential is written');

    const at_once = await Promise.all(Array.from({ length: 30 }, (_, i) => send(i % 2 ? one : two, '/slow', 's1')));
    assert.equal(times('/slow'), 1);
    assert.deepEqual([201, 425].map((s) => at_once.filter((a) => a.status === s).length), [1, 29]);
    same(at_once.find((a) => a.status === 201), await send(one, '/slow', 's1'));
    said('30 at once over two processes: one is carried out, 29 get 425');

    assert.deepEqual([(await send(one, '/fails', 'f1')).status, times('/fails')], [500, 1]);
    const before = keys().length;
    const again = await send(two, '/fails', 'f1');
    assert.deepEqual([again.status, times('/fails'), keys().length], [201, 2, before + 1]);
    same(again, await send(one, '/fails', 'f1'));
    said('a failure may be tried again, and then its success is kept');

    const ask = { accept: 'application/graphql-response+json, application/json' };
    for (const [i, { made: yes, answer }] of JSON.parse(readFileSync(join(here, 'graphql-answers.json'), 'utf8')).entries()) {
      const was = times('/graphql'), body = JSON.stringify(answer);
      for (const to of [one, two]) assert.equal((await send(to, '/graphql', `g${i}`, { headers: ask, body })).text, body);
      assert.equal(times('/graphql') - was, yes ? 1 : 2, body);
    }
    const was = times('/graphql');
    for (const to of [one, two]) await send(to, '/graphql', 'not asked', { body: '{"data":null}' });
    assert.equal(times('/graphql') - was, 1);
    said("a GraphQL answer that says no with status 200 may be tried again, one that says yes isn't");

    for (const path of ['/gzip', '/pieces', '/empty', '/twice']) { const a = await send(one, path, 'p1'); same(a, await send(two, path, 'p1')); assert.equal(times(path), 1); if (path === '/gzip') assert.match(gunzipSync(a.body).toString(), /^n\d+$/); if (path === '/pieces') assert.equal(a.text, 'abcd'); if (path === '/twice') assert.equal(a.text, 'one'); }
    assert.equal(times('ended'), 1);
    said('answers compressed, in pieces, empty, or ended twice');

    const stream = await send(one, '/events', 'e1');
    assert(stream.held > 400, String(stream.held));
    same(stream, await send(two, '/events', 'e1'));
    const long = await send(one, '/long', 'l1'), short = await send(one, '/long', 'l1');
    assert.deepEqual([long.body.length, long.headers['content-type'], short.status, times('/long'), times('/events')], [LONG, 'text/csv', 200, 1, 1]);
    assert.match(short.text, /too long to keep/);
    said('events go out as they come; of a very long answer only the status is kept');

    await assert.rejects(send(one, '/slow', 'h1', { until: 200 }));
    assert.equal((await send(one, '/slow', 'h1')).status, 425);
    await wait(700);
    assert.deepEqual([(await send(one, '/slow', 'h1')).status, times('/slow')], [201, 2]);
    said('a client that hangs up finds the answer when it comes back');

    send(one, '/never', 'n1').catch(() => {});
    while (!times('/never')) await wait(20);
    const claims = keys().map((f) => join(folder, f)), open = claims.find((f) => readFileSync(f, 'utf8').split('\n').length === 2);
    assert.equal((await send(two, '/never', 'n1')).status, 425);
    await one.stop();
    const halfway = await send(two, '/never', 'n1');
    assert.deepEqual([halfway.status, times('/never')], [409, 1]);
    one = await serve();
    assert.equal((await send(one, '/never', 'n1')).status, 409);
    same(first, await send(one, '/orders', 'o1'));
    assert(halfway.text.includes(open), halfway.text);
    await assert.rejects(send(one, '/dies', 'd1'));
    await one.gone;
    assert.equal((await send(two, '/dies', 'd1')).status, 409);
    said('kill -9 or a crash halfway: 409 from then on, which names the file, and what was done before is still known');

    // Another computer or container, whose processes can't be asked for: it's alive as long as it says so.
    writeFileSync(open, readFileSync(open, 'utf8').replace('"here":"', '"here":"other'));
    assert.equal((await send(two, '/never', 'n1')).status, 425);
    const old = (s) => new Date(Date.now() - s * 1000);
    utimesSync(open, old(60), old(60));
    assert.equal((await send(two, '/never', 'n1')).status, 409);
    writeFileSync(open, '');
    assert.equal((await send(two, '/never', 'n1')).status, 425);
    rmSync(open);
    send(two, '/never', 'n1').catch(() => {});
    while (times('/never') < 2) await wait(20);
    utimesSync(open, old(20), old(20));
    await wait(5500);
    assert.equal((await send(two, '/never', 'n1')).status, 425);
    said('a process elsewhere counts as working on its key while it says so; without the file the key is free again');

    const kept = keys().length, aged = keys().map((f) => join(folder, f)).filter((f) => f !== open).slice(0, 3);
    for (const f of aged) utimesSync(f, old(31 * 86400), old(31 * 86400));
    one = await serve();
    await send(one, '/orders', 'o9');
    for (let i = 0; i < 100 && keys().length !== kept - 2; i++) await wait(20);
    assert.equal(keys().length, kept - 2);
    assert.equal(readFileSync(join(folder, '.gitignore'), 'utf8'), '*\n');
    said('after 30 days a key is forgotten');
  } finally {
    for (const c of running) c.kill('SIGKILL');
    await wait(100);
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
