// node tests/prisma.mjs [VERSION...] : tests that the file which `bloodline make` puts into an app, as it stands in make.blood, sends
// what a transaction of the real Prisma keeps, and never what it undoes. Prisma doesn't say when a transaction ends, so the file
// listens inside it: this is what tells when a version of Prisma no longer works that way. It needs Node 22.18 or later, gets
// Prisma from npm, and deletes what it makes. It uses SQLite, and also the PostgreSQL database that POSTGRES_URL names, if there is
// one: in that it works in a new schema, which it deletes at the end, and touches nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSIONS = ['6.19.3', '7.10.1'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let cleanUp = async () => {};

/** What runs inside the app's folder, against the database that `prisma db push` made there. */
async function run(folder, version, postgres, schema) {
  const need = createRequire(join(folder, 'package.json'));
  const { PrismaClient } = need('@prisma/client');
  const adapter = version > 6 && postgres ? new (need('@prisma/adapter-pg').PrismaPg)({ connectionString: postgres }, { schema }) : version > 6 ? new (need('@prisma/adapter-better-sqlite3').PrismaBetterSqlite3)({ url: `file:${join(folder, 'app.db')}` }) : undefined;
  const got = [];
  const bloodline = createServer((q, r) => {
    let body = '';
    q.on('data', (d) => { body += d; }).on('end', () => { got.push(JSON.parse(body)); r.end('{}'); });
  });
  await new Promise((r) => bloodline.listen(0, '127.0.0.1', r));
  const sender = join(folder, 'send-to-bloodline.ts'), code = readFileSync(sender, 'utf8');
  writeFileSync(sender, code.replace('%PORT%', String(bloodline.address().port)).replace('%USED%', '{"id":true,"name":true,"total":true,"stock":true}').replace('%OLDER%', 'false').replace('%FOLDER%', 'demo'));
  process.env.BLOODLINE_UNSENT = join(folder, 'unsent');
  const { sendToBloodline } = await import(pathToFileURL(sender).href);

  const db = new PrismaClient(adapter ? { adapter } : {});
  cleanUp = async () => { if (postgres) await db.$executeRawUnsafe(`drop schema ${schema} cascade`); await db.$disconnect(); };
  const add = async (tx, name) => {
    const order = await tx.order.create({ data: { name, total: '19.90', stock: 12345678901n } });
    await sendToBloodline(order, String(order.id), tx);
  };
  const ends = async (what) => { try { await what; return 'kept'; } catch { return 'undone'; } };
  const no = () => { throw new Error('no'); };

  await add(db, 'no transaction');
  assert.equal(await ends(db.$transaction(async (tx) => {
    await add(tx, 'kept');
    await add(tx, 'kept too');
    await wait(300);
    assert.deepEqual(got.map((g) => g.name), ['no transaction']);
  })), 'kept');
  assert.equal(await ends(db.$transaction(async (tx) => { await add(tx, 'undone'); no(); })), 'undone');
  assert.equal(await ends(db.$transaction(async (tx) => { await add(tx, 'too slow'); await wait(500); }, { timeout: 200 })), 'undone');
  const more = db.$extends({ query: { order: { create: ({ args, query }) => query(args) } } });
  assert.equal(await ends(more.$transaction(async (tx) => { await add(tx, 'extended'); })), 'kept');
  assert.equal(await ends(more.$transaction(async (tx) => { await add(tx, 'extended, undone'); no(); })), 'undone');

  if (version > 6) {
    // From 7 on they can stand in each other.
    assert.equal(await ends(db.$transaction(async (tx) => {
      await add(tx, 'outer');
      await tx.$transaction(async (a) => { await add(a, 'inner'); await a.$transaction((b) => add(b, 'innermost')); });
      await ends(tx.$transaction(async (a) => { await add(a, 'inner, undone'); await a.$transaction((b) => add(b, 'kept in one undone')); no(); }));
      await tx.$transaction(async (a) => { await add(a, 'around one undone'); await ends(a.$transaction(async (b) => { await add(b, 'innermost, undone'); no(); })); });
      await wait(200);
      assert.equal(got.some((g) => g.name.startsWith('inner') || g.name === 'outer'), false);
    })), 'kept');
    assert.equal(await ends(db.$transaction(async (tx) => { await tx.$transaction((a) => add(a, 'kept in one undone')); no(); })), 'undone');
  }

  if (postgres) {
    // After an error that the app swallows, PostgreSQL undoes the transaction and says that it's committed.
    assert.equal(await ends(db.$transaction(async (tx) => { await add(tx, 'lost without a word'); await tx.$queryRawUnsafe('select * from nowhere').catch(() => {}); })), 'kept');
  }

  const saved = (await db.order.findMany()).map((o) => o.name).sort();
  for (let i = 0; i < 100 && got.length < saved.length; i++) await wait(100);
  await wait(300);
  assert.deepEqual(got.map((g) => g.name).sort(), saved);
  assert.deepEqual(saved, ['no transaction', 'kept', 'kept too', 'extended', ...(version > 6 ? ['outer', 'inner', 'innermost', 'around one undone'] : [])].sort());
  assert.deepEqual({ ...got[0], id: 1 }, { id: 1, name: 'no transaction', total: 19.9, stock: 12345678901 });
  assert.deepEqual(readdirSync(join(process.env.BLOODLINE_UNSENT, 'demo')).filter((f) => f !== '.gitignore'), []);
  bloodline.close();
}

if (process.argv[2] === 'run') {
  try { await run(process.argv[3], Number(process.argv[4]), process.argv[5], process.argv[6]); } finally { await cleanUp(); }
  process.exit(0);
}

const make = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../core/connect/make.blood'), 'utf8');
const sender = /const SEND_TS: str = r#"([\s\S]*?)"#\n/.exec(make)[1];
for (const version of process.argv.length > 2 ? process.argv.slice(2) : VERSIONS) {
  const major = Number(version.split('.')[0]);
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-prisma-'));
  const sh = (what, ...args) => {
    try {
      execFileSync(what, args, { cwd: folder, stdio: 'pipe', env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: '1', CHECKPOINT_DISABLE: '1' } });
    } catch (e) {
      throw new Error(`${what} ${args.join(' ')}\n${e.stdout}${e.stderr}`);
    }
  };
  try {
    writeFileSync(join(folder, 'package.json'), '{ "name": "app", "private": true }');
    sh('npm', 'install', '--no-audit', '--no-fund', `prisma@${version}`, `@prisma/client@${version}`, ...(major > 6 ? [`@prisma/adapter-better-sqlite3@${version}`, `@prisma/adapter-pg@${version}`] : []));
    mkdirSync(join(folder, 'prisma'));
    const schema = `bloodline_test_${randomUUID().slice(0, 8)}`;
    for (const postgres of ['', ...(process.env.POSTGRES_URL ? [process.env.POSTGRES_URL] : [])]) {
      const url = postgres ? `${postgres}${postgres.includes('?') ? '&' : '?'}schema=${schema}` : `file:${join(folder, 'app.db')}`;
      writeFileSync(join(folder, 'prisma/schema.prisma'), `generator client {\n  provider = "prisma-client-js"\n}\n\ndatasource db {\n  provider = "${postgres ? 'postgresql' : 'sqlite'}"\n${major > 6 ? '' : `  url      = "${url}"\n`}}\n\nmodel Order {\n  id    Int     @id @default(autoincrement())\n  name  String\n  total Decimal\n  stock BigInt\n}\n`);
      if (major > 6) writeFileSync(join(folder, 'prisma.config.ts'), `export default { schema: 'prisma/schema.prisma', datasource: { url: '${url}' } };\n`);
      sh(join(folder, 'node_modules/.bin/prisma'), 'db', 'push');
      sh(join(folder, 'node_modules/.bin/prisma'), 'generate');
      writeFileSync(join(folder, 'send-to-bloodline.ts'), sender);
      rmSync(join(folder, 'unsent'), { recursive: true, force: true });
      sh(process.execPath, '--experimental-strip-types', fileURLToPath(import.meta.url), 'run', folder, String(major), postgres, schema);
      console.log(`ok: Prisma ${version} with ${postgres ? 'PostgreSQL' : 'SQLite'}: what a transaction keeps is sent once it's over, and nothing that is undone`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
