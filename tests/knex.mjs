// node tests/knex.mjs [VERSION...] : tests that the file which `bloodline make` puts into an app, as it stands in make.blood, sends
// what a transaction of the real Knex keeps, and never what it undoes. It needs Node 22.18 or later, gets Knex from npm, and deletes
// what it makes. It uses SQLite, and also the PostgreSQL database that POSTGRES_URL names, if there is one: in that it works in a new
// schema, which it deletes at the end, and touches nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSIONS = ['3'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let cleanUp = async () => {};

/** What runs inside the app's folder. */
async function run(folder, postgres) {
  const got = [];
  const bloodline = createServer((q, r) => {
    let body = '';
    q.on('data', (d) => { body += d; }).on('end', () => { got.push(JSON.parse(body).name); r.end('{}'); });
  });
  await new Promise((r) => bloodline.listen(0, '127.0.0.1', r));
  const sender = join(folder, 'send-to-bloodline.ts'), code = readFileSync(sender, 'utf8');
  writeFileSync(sender, code.replace('%PORT%', String(bloodline.address().port)).replace('%USED%', '{"id":true,"name":true}').replace('%OLDER%', 'false').replace('%FOLDER%', 'demo'));
  const unsent = join(folder, postgres ? 'unsent-postgres' : 'unsent-sqlite');
  process.env.BLOODLINE_UNSENT = unsent;
  const { sendToBloodline } = await import(pathToFileURL(sender).href);

  const knex = createRequire(join(folder, 'package.json'))('knex');
  const schema = `bloodline_test_${randomUUID().slice(0, 8)}`;
  const db = knex(postgres ? { client: 'pg', connection: postgres, searchPath: [schema] } : { client: 'better-sqlite3', connection: { filename: join(folder, 'app.db') }, useNullAsDefault: true });
  if (postgres) await db.raw(`create schema ${schema}`);
  cleanUp = async () => { if (postgres) await db.raw(`drop schema ${schema} cascade`); await db.destroy(); };
  await db.schema.createTable('orders', (t) => { t.increments('id'); t.text('name'); });
  const add = async (trx, name) => {
    const [order] = await trx('orders').insert({ name }).returning('*');
    await sendToBloodline(order, String(order.id), trx);
  };
  const ends = async (what) => { try { await what; return 'kept'; } catch { return 'undone'; } };
  const no = () => { throw new Error('no'); };

  await add(db, 'no transaction');
  assert.equal(await ends(db.transaction(async (trx) => { await add(trx, 'kept'); await wait(200); assert.deepEqual(got, ['no transaction']); })), 'kept');
  assert.equal(await ends(db.transaction(async (trx) => { await add(trx, 'undone'); no(); })), 'undone');
  assert.equal(await ends(db.transaction(async (trx) => {
    await add(trx, 'outer');
    await trx.transaction((a) => add(a, 'inner'));
    await ends(trx.transaction(async (a) => { await add(a, 'inner, undone'); no(); }));
  })), 'kept');
  assert.equal(await ends(db.transaction(async (trx) => { await trx.transaction((a) => add(a, 'kept in one undone')); no(); })), 'undone');
  const hand = await db.transaction();
  await add(hand, 'by hand');
  await hand.commit();
  const back = await db.transaction();
  await add(back, 'by hand, undone');
  await back.rollback();
  if (postgres) {
    // After an error that the app swallows, PostgreSQL undoes the transaction and says that it's committed.
    assert.equal(await ends(db.transaction(async (trx) => { await add(trx, 'lost without a word'); await trx.raw('select * from nowhere').catch(() => {}); })), 'kept');
  }

  const saved = (await db('orders')).map((o) => o.name).sort();
  for (let i = 0; i < 100 && got.length < saved.length; i++) await wait(50);
  await wait(200);
  assert.deepEqual([...got].sort(), saved);
  assert.deepEqual(saved, ['by hand', 'inner', 'kept', 'no transaction', 'outer']);
  assert.deepEqual(readdirSync(join(unsent, 'demo')).filter((f) => f !== '.gitignore'), []);
  bloodline.close();
}

if (process.argv[2] === 'run') {
  try { await run(process.argv[3], process.argv[4]); } finally { await cleanUp(); }
  process.exit(0);
}

const make = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../core/connect/make.blood'), 'utf8');
const sender = /const SEND_TS: str = r#"([\s\S]*?)"#\n/.exec(make)[1];
for (const version of process.argv.length > 2 ? process.argv.slice(2) : VERSIONS) {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-knex-'));
  const sh = (what, ...args) => {
    try {
      execFileSync(what, args, { cwd: folder, stdio: 'pipe' });
    } catch (e) {
      throw new Error(`${what} ${args.join(' ')}\n${e.stdout}${e.stderr}`);
    }
  };
  try {
    writeFileSync(join(folder, 'package.json'), '{ "name": "app", "private": true }');
    sh('npm', 'install', '--no-audit', '--no-fund', `knex@${version}`, 'better-sqlite3@12', 'pg@8');
    for (const postgres of ['', ...(process.env.POSTGRES_URL ? [process.env.POSTGRES_URL] : [])]) {
      writeFileSync(join(folder, 'send-to-bloodline.ts'), sender);
      sh(process.execPath, '--experimental-strip-types', fileURLToPath(import.meta.url), 'run', folder, postgres);
      console.log(`ok: Knex ${version} with ${postgres ? 'PostgreSQL' : 'SQLite'}: what a transaction keeps is sent once it's over, and nothing that is undone`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
