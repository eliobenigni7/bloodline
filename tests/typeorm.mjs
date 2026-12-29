// node tests/typeorm.mjs [VERSION...] : tests that the file which `bloodline make` puts into an app, as it stands in make.blood,
// sends what a transaction of the real TypeORM keeps, and never what it undoes. It needs Node 22.18 or later, gets TypeORM from npm, and
// deletes what it makes. It uses SQLite, and also the PostgreSQL database that POSTGRES_URL names, if there is one: there each
// transaction has a connection of its own. In that database it works in a new schema, which it deletes at the end, and touches nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VERSIONS = ['0.3.31', '1.1.4'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let cleanUp = async () => {};

/** What runs inside the app's folder. */
async function run(folder, postgres) {
  const need = createRequire(join(folder, 'package.json'));
  need('reflect-metadata');
  const { DataSource, EntitySchema } = need('typeorm');
  const { addTransactionalDataSource, initializeTransactionalContext, runInTransaction, StorageDriver } = need('typeorm-transactional');
  const got = [];
  const bloodline = createServer((q, r) => {
    let body = '';
    q.on('data', (d) => { body += d; }).on('end', () => { got.push(JSON.parse(body)); r.end('{}'); });
  });
  await new Promise((r) => bloodline.listen(0, '127.0.0.1', r));
  const sender = join(folder, 'send-to-bloodline.ts'), code = readFileSync(sender, 'utf8');
  writeFileSync(sender, code.replace('%PORT%', String(bloodline.address().port)).replace('%USED%', '{"id":true,"name":true}').replace('%OLDER%', 'false').replace('%FOLDER%', 'demo'));
  const unsent = join(folder, postgres ? 'unsent-postgres' : 'unsent-sqlite');
  process.env.BLOODLINE_UNSENT = unsent;
  const { sendToBloodline } = await import(pathToFileURL(sender).href);

  class Order {}
  const orders = new EntitySchema({ name: 'Order', target: Order, tableName: 'orders', columns: { id: { type: Number, primary: true, generated: true }, name: { type: String } } });
  const schema = `bloodline_test_${randomUUID().slice(0, 8)}`;
  const source = () => new DataSource({ ...(postgres ? { type: 'postgres', url: postgres, schema } : { type: 'better-sqlite3', database: join(folder, 'app.db') }), entities: [orders], synchronize: true });
  const direct = async (sql) => { if (!postgres) return; const c = new (need('pg').Client)(postgres); await c.connect(); await c.query(sql); await c.end(); };
  await direct(`create schema ${schema}`);
  cleanUp = () => direct(`drop schema ${schema} cascade`);
  const db = await source().initialize();
  const names = [];
  // Through a manager, as the lines that `connect` adds hand it on.
  const add = async (name, manager, given = manager) => {
    const order = await manager.save(Order, { name });
    await sendToBloodline(order, String(order.id), given);
  };
  const ends = async (what) => { try { await what; return 'kept'; } catch { return 'undone'; } };
  const no = () => { throw new Error('no'); };
  const nothingYet = async (before) => { await wait(150); assert.deepEqual(got.map((g) => g.name).sort(), [...before].sort()); };
  const sent = async (...more) => {
    names.push(...more);
    for (let i = 0; i < 100 && got.length < names.length; i++) await wait(50);
    await wait(100);
    assert.deepEqual(got.map((g) => g.name).sort(), [...names].sort());
  };

  await add('no transaction', db.manager, db.getRepository(Order));
  await sent('no transaction');

  assert.equal(await ends(db.transaction(async (manager) => {
    await add('kept', manager);
    await add('kept, by its repository', manager, manager.getRepository(Order));
    await nothingYet(['no transaction']);
  })), 'kept');
  await sent('kept', 'kept, by its repository');
  assert.equal(await ends(db.transaction(async (manager) => { await add('undone', manager); no(); })), 'undone');
  await sent();

  // In each other
  assert.equal(await ends(db.transaction(async (manager) => {
    const before = [...names];
    await add('outer', manager);
    await manager.transaction(async (a) => { await add('inner', a); await a.transaction((b) => add('innermost', b)); });
    await ends(manager.transaction(async (a) => { await add('inner, undone', a); await a.transaction((b) => add('kept in one undone', b)); no(); }));
    await manager.transaction(async (a) => { await add('around one undone', a); await ends(a.transaction(async (b) => { await add('innermost, undone', b); no(); })); });
    await nothingYet(before);
  })), 'kept');
  await sent('outer', 'inner', 'innermost', 'around one undone');
  assert.equal(await ends(db.transaction(async (manager) => { await manager.transaction((a) => add('kept in one undone', a)); no(); })), 'undone');
  await sent();

  // By hand, twice with the same runner
  const runner = db.createQueryRunner();
  await runner.startTransaction();
  await add('by hand', runner.manager);
  await nothingYet([...names]);
  await runner.commitTransaction();
  await sent('by hand');
  await runner.startTransaction();
  await add('by hand, undone', runner.manager, runner);
  await runner.rollbackTransaction();
  await runner.startTransaction();
  await add('by hand again', runner.manager);
  await runner.commitTransaction();
  await add('after it', runner.manager);
  await runner.release();
  await sent('by hand again', 'after it');

  if (postgres) {
    // Side by side, each on its own connection
    await Promise.all(Array.from({ length: 8 }, (_, i) => ends(db.transaction(async (manager) => { await add(`beside ${i}`, manager); await wait(20 * (i % 3)); if (i % 2) no(); }))));
    await sent('beside 0', 'beside 2', 'beside 4', 'beside 6');
    // A commit that the database refuses
    await db.query(`create table ${schema}.only_one (x int unique deferrable initially deferred)`);
    const twice = async (manager) => { for (let i = 0; i < 2; i++) await manager.query(`insert into ${schema}.only_one values (1)`); };
    assert.equal(await ends(db.transaction(async (manager) => { await add('refused at the end', manager); await twice(manager); })), 'undone');
    // Nobody undoes this one: its connection is let go.
    const left = db.createQueryRunner();
    await left.startTransaction();
    await add('left open', left.manager);
    await twice(left.manager);
    assert.equal(await ends(left.commitTransaction()), 'undone');
    await left.release();
    // After an error that the app swallows, PostgreSQL undoes the transaction and says that it's committed.
    assert.equal(await ends(db.transaction(async (manager) => { await add('lost without a word', manager); await manager.query('select * from nowhere').catch(() => {}); })), 'kept');
    // Unless it was in a transaction of its own.
    await db.transaction(async (manager) => { await add('after a mistake', manager); await ends(manager.transaction((a) => a.query('select * from nowhere'))); });
    await sent('after a mistake');
  }
  await db.destroy();

  // With the decorator of typeorm-transactional the code around the save doesn't show the transaction: the app's own repository does.
  initializeTransactionalContext({ storageDriver: StorageDriver.AUTO });
  const quiet = addTransactionalDataSource(source());
  await quiet.initialize();
  const repository = quiet.getRepository(Order);
  const place = async (name) => { const order = await repository.save({ name }); await sendToBloodline(order, String(order.id), repository); };
  assert.equal(await ends(runInTransaction(async () => { await place('decorated'); await nothingYet([...names]); })), 'kept');
  assert.equal(await ends(runInTransaction(async () => { await place('decorated, undone'); no(); })), 'undone');
  await sent('decorated');
  const saved = (await repository.find()).map((o) => o.name);
  await quiet.destroy();

  assert.deepEqual(got.map((g) => g.name).sort(), saved.sort());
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
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-typeorm-'));
  const sh = (what, ...args) => {
    try {
      execFileSync(what, args, { cwd: folder, stdio: 'pipe' });
    } catch (e) {
      throw new Error(`${what} ${args.join(' ')}\n${e.stdout}${e.stderr}`);
    }
  };
  try {
    writeFileSync(join(folder, 'package.json'), '{ "name": "app", "private": true }');
    sh('npm', 'install', '--no-audit', '--no-fund', `typeorm@${version}`, 'better-sqlite3@12', 'pg@8', 'reflect-metadata@0.2', 'typeorm-transactional@0.6');
    for (const postgres of ['', ...(process.env.POSTGRES_URL ? [process.env.POSTGRES_URL] : [])]) {
      writeFileSync(join(folder, 'send-to-bloodline.ts'), sender);
      sh(process.execPath, '--experimental-strip-types', fileURLToPath(import.meta.url), 'run', folder, postgres);
      console.log(`ok: TypeORM ${version} with ${postgres ? 'PostgreSQL' : 'SQLite'}: what a transaction keeps is sent once it's over, and nothing that is undone`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
