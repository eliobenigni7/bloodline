/* eslint-disable */
// Hands a record to Bloodline, which delivers it. Made by `bloodline make`; it needs Node 18 or later and nothing else.
// The record is written to a folder first, and leaves it when Bloodline has it: if Bloodline is down, it's sent later, also
// after a restart. Two processes of the same app can share the folder.
// When a record changes, `sendToBloodline.change` sends it again: one that never went as a new record is left alone.
// Bloodline integration: storefront-warehouse
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { channel } from "node:diagnostics_channel";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

// The values that its rules use. Nothing else of a record leaves the app, or is written down: after a rule starts to use another
// value, `bloodline sender` brings this up to date.
const used = {"orderNumber":true,"deliveryMethod":true,"paidAt":true,"deliveryAddress":{"lastName":true,"firstName":true,"company":true,"street":true,"houseNumber":true,"addressLine2":true,"postalCode":true,"city":true,"province":true,"country":true},"customer":{"phone":true,"email":true},"lines":[{"sku":true,"title":true,"quantity":true,"unitWeightGrams":true}],"subtotalCents":true,"discountCents":true,"currency":true,"deliveryNote":true};

// A folder of its own, since the app may feed other integrations too. Before that one, whatever a sender of an older version, which
// this one took the place of, left in the folder that all of them shared.
const older = false;
const base = process.env.BLOODLINE_UNSENT ?? "bloodline-unsent";
const folder = join(base, "storefront-warehouse");
const folders = older ? [base, folder] : [folder];
let sending = false;
let again = false;
let astray = false;
let last = 0;
const held = new Set<string>();
const ends = new WeakMap<object, Promise<boolean>>();

// What Bloodline itself changes here must not come back to it as news. Its requests name the sender that this is about, and what the app
// saves while it answers one of them is marked: Bloodline takes note of it and sends it nowhere.
const asked = new AsyncLocalStorage<boolean>();
const requests = channel("http.server.request.start");
requests.subscribe((message: any) => asked.enterWith(message.request?.headers["bloodline-echo"] === "storefront-warehouse"));

/** `trx` is the transaction of Knex, Prisma or TypeORM that saves the record, or a repository inside it, if there is one: the record goes when that is over, and only if it stays. */
export async function sendToBloodline(record: unknown, key: string, trx?: unknown): Promise<void> {
  await keep(record, key, trx, false);
}

/** The same for a record that was there before and has changed. */
sendToBloodline.change = (record: unknown, key: string, trx?: unknown): Promise<void> => keep(record, key, trx, true);

async function keep(record: unknown, key: string, trx: unknown, change: boolean): Promise<void> {
  if (!key || key === "undefined" || key === "null") {
    console.error("Not sent to Bloodline: the record has no id to tell it from the others");
    return;
  }
  const version = (last = Math.max(Date.now() * 1000, last + 1));
  const echo = asked.getStore() === true;
  const kept = stays(trx);
  try {
    const all = JSON.stringify(await record, plain());
    const text = JSON.stringify({ key, version, change, echo, used, record: only(all === undefined ? null : JSON.parse(all), used) });
    // People's data doesn't belong in version control.
    if (await mkdir(folder, { recursive: true })) await writeFile(join(folder, ".gitignore"), "*\n");
    const file = join(folder, `${version}-${randomUUID()}`);
    const part = `${file}.part`;
    const out = await open(part, "w");
    try {
      await out.writeFile(text);
      await out.sync();
    } finally {
      await out.close();
    }
    if (kept) {
      held.add(`${basename(file)}.held`);
      await rename(part, `${file}.held`);
      void kept.then((yes) => settle(file, yes));
      return;
    }
    await rename(part, `${file}.event`);
    void sendWaiting();
  } catch (error) {
    // The record is saved already, so the app goes on: its own work must not fail for this.
    console.error(`Bloodline couldn't keep ${key}, so it was NOT sent`, error);
  }
}

// The part of a value that `form` names. What isn't what the rules take it for stays wrong, so that Bloodline says so.
function only(value: any, form: any): unknown {
  if (form === true || value === null) return value;
  if (Array.isArray(form)) return Array.isArray(value) ? value.map((item) => only(item, form[0])) : {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(Object.keys(form).filter((name) => Object.prototype.hasOwnProperty.call(value, name)).map((name) => [name, only(value[name], form[name])]));
}

// What JSON can't hold as it is: the large and the exact numbers of a database become a number, or text where a number would lose
// digits, and a record that points back to one it is in, as an order's lines do to their order, isn't repeated there.
function plain(): (this: any, name: string, value: unknown) => unknown {
  const around: unknown[] = [];
  return function (name, value) {
    const from = this[name];
    if (typeof from === "bigint" || /Decimal/.test(Object.prototype.toString.call(from))) return String(Number(from)) === String(from) ? Number(from) : String(from);
    if (typeof value !== "object" || value === null) return value;
    while (around.length > 0 && around[around.length - 1] !== this) around.pop();
    if (around.includes(value)) return undefined;
    around.push(value);
    return value;
  };
}

// Whether what a transaction saves stays, once it and those around it are over. Nothing when it's no transaction.
function stays(trx: any): Promise<boolean> | undefined {
  return trx ? (staysPrisma(trx) ?? staysKnex(trx) ?? staysTypeorm(trx)) : undefined;
}

// After an error that the app passes over, PostgreSQL undoes the whole transaction at its end and still calls it committed. Until then it
// refuses everything with this code: `ask` is a question to it, right before the end.
async function isLost(database: unknown, ask: () => Promise<unknown>): Promise<boolean> {
  if (!/postgres|cockroach/.test(String(database))) return false;
  try {
    await ask();
  } catch (error: any) {
    return [error?.code, error?.driverError?.code, error?.meta?.code, error?.meta?.driverAdapterError?.cause?.originalCode, error?.message].some((said) => String(said).includes("25P02"));
  }
  return false;
}

type Waiting = { level: number; done: (kept: boolean) => void };
type Ending = { waiting: Waiting[]; stack: unknown[]; lost: () => Promise<boolean>; undone?: { scope: unknown; level: number } };
const engines = new WeakMap<object, Map<string, Ending>>();
let told = false;

// Prisma doesn't say when a transaction ends, but every end goes through its engine: that is where this listens.
function staysPrisma(tx: any): Promise<boolean> | undefined {
  // Only the client of a transaction can't connect.
  if (typeof tx.$queryRaw !== "function" || typeof tx.$connect === "function") return undefined;
  // From version 7 on transactions can stand in each other: `stack` has those that are open.
  const scope = tx[Symbol.for("prisma.client.transaction.scope_context")];
  const id = scope?.txId ?? tx[Symbol.for("prisma.client.transaction.id")];
  const engine = tx._engine;
  if (typeof id !== "string" || typeof engine?.transaction !== "function") {
    if (!told) console.error("Bloodline can't tell when a transaction of this version of Prisma ends: its records are sent at once, also when it's undone");
    told = true;
    return undefined;
  }
  let open = engines.get(engine);
  if (!open) {
    open = new Map();
    engines.set(engine, open);
    listen(engine, open);
  }
  const stack: unknown[] = scope?.scopeState?.stack ?? [];
  const ending = open.get(id) ?? { waiting: [], stack, lost: () => isLost(tx._activeProvider, () => tx.$queryRawUnsafe("SELECT 1")) };
  open.set(id, ending);
  const level = Math.max(1, stack.indexOf(scope?.scopeId) + 1);
  return new Promise((done) => ending.waiting.push({ level, done }));
}

function listen(engine: any, open: Map<string, Ending>): void {
  const transaction = engine.transaction;
  engine.transaction = async function (this: unknown, action: string, headers: unknown, info: any) {
    const ending = action === "start" ? undefined : open.get(info?.id);
    if (!ending) return transaction.call(this, action, headers, info);
    // Which of the transactions in each other ends: the last one that is open. When one that wasn't closed is undone with
    // those around it, Prisma says so once for each.
    const scope = ending.stack.at(-1);
    let level = Math.max(1, ending.stack.length);
    let answer: unknown;
    let lost = false;
    if (action === "rollback") {
      if (ending.undone && ending.undone.scope === scope) level = Math.max(1, ending.undone.level - 1);
      ending.undone = { scope, level };
    } else {
      if (level === 1 && ending.waiting.length > 0) lost = await ending.lost();
      // When this fails, Prisma undoes the transaction and says so.
      answer = await transaction.call(this, action, headers, info);
    }
    const inside = ending.waiting.filter((w) => w.level >= level);
    if (action === "rollback" || level === 1) {
      ending.waiting = ending.waiting.filter((w) => w.level < level);
      if (!ending.waiting.length && level === 1) open.delete(info.id);
      for (const w of inside) w.done(action !== "rollback" && !lost);
    } else for (const w of inside) w.level = level - 1;
    return action === "rollback" ? transaction.call(this, action, headers, info) : answer;
  };
}

function staysKnex(trx: any): Promise<boolean> | undefined {
  if (!trx.executionPromise || typeof trx.rollback !== "function") return undefined;
  const known = ends.get(trx);
  if (known) return known;
  // Undone without an error, as after a preview, it ends like one that is kept.
  let undone = false;
  const { commit, rollback } = trx;
  if (!trx.parentTransaction && typeof commit === "function" && /postgres/.test(trx.client?.dialect)) {
    trx.commit = async (...value: unknown[]) => {
      undone = (await isLost(trx.client.dialect, () => trx.raw("SELECT 1"))) || undone;
      return commit.apply(trx, value);
    };
  }
  trx.rollback = (...why: unknown[]) => {
    undone = true;
    return rollback.apply(trx, why);
  };
  const around = stays(trx.parentTransaction) ?? true;
  const end: Promise<boolean> = trx.executionPromise.then(() => !undone && around, () => false);
  ends.set(trx, end);
  return end;
}

const runners = new WeakMap<object, Waiting[]>();

// A manager or a repository of TypeORM that stands in a transaction has its query runner, and every end goes through that.
function staysTypeorm(given: any): Promise<boolean> | undefined {
  const runner = given.manager?.queryRunner ?? given.queryRunner ?? given;
  if (!runner.isTransactionActive || typeof runner.commitTransaction !== "function" || typeof runner.rollbackTransaction !== "function") return undefined;
  // Transactions can stand in each other: the depth says how many are open.
  const depth = () => Math.max(1, runner.transactionDepth ?? 1);
  let waiting = runners.get(runner);
  if (!waiting) {
    const all: Waiting[] = (waiting = []);
    runners.set(runner, all);
    const { commitTransaction, rollbackTransaction, release } = runner;
    const end = (level: number, kept: boolean) => {
      for (const w of all.splice(0)) {
        if (w.level < level) all.push(w);
        else if (kept && level > 1) all.push({ ...w, level: level - 1 });
        else w.done(kept);
      }
    };
    runner.commitTransaction = async function (this: unknown, ...how: unknown[]) {
      const level = depth();
      const lost = level === 1 && all.length > 0 && (await isLost((runner.dataSource ?? runner.connection)?.options?.type, () => runner.query("SELECT 1")));
      // When this fails, whoever asked for it undoes the transaction or lets go of the connection.
      const answer = await commitTransaction.apply(this, how);
      end(level, !lost);
      return answer;
    };
    runner.rollbackTransaction = async function (this: unknown, ...how: unknown[]) {
      end(depth(), false);
      return rollbackTransaction.apply(this, how);
    };
    // The database undoes what is still open then. With SQLite all share one connection, which this leaves as it is.
    runner.release = async function (this: unknown, ...how: unknown[]) {
      const answer = await release.apply(this, how);
      if (runner.isReleased) end(1, false);
      return answer;
    };
  }
  const all = waiting;
  return new Promise((done) => all.push({ level: depth(), done }));
}

async function settle(file: string, yes: boolean): Promise<void> {
  try {
    if (yes) await rename(`${file}.held`, `${file}.event`);
    else await rm(`${file}.held`, { force: true });
  } catch (error) {
    console.error(`Bloodline couldn't go on with ${file}.held`, error);
  }
  if (yes) void sendWaiting();
}

// Records whose transaction was open when the app stopped: nothing here tells whether they were kept.
async function tellHeld(): Promise<void> {
  const left: string[] = [];
  for (const where of folders) {
    for (const name of await readdir(where).catch(() => [] as string[])) {
      if (!name.endsWith(".held") || held.has(name)) continue;
      const from = await stat(join(where, name)).catch(() => undefined);
      if (!from || Date.now() - from.mtimeMs < 600_000) continue;
      held.add(name);
      left.push(name);
    }
  }
  if (left.length) console.error(`${left.length} records in ${folders.join(" and ")} were NOT sent to Bloodline: the app stopped while it was saving them. Where the record is there after all, rename the file to end in .event; delete the others: ${left.slice(0, 5).join(", ")}${left.length > 5 ? " and the rest that end in .held" : ""}`);
}

async function waiting(): Promise<string[]> {
  const all = await Promise.all(folders.map(async (where) => (await readdir(where).catch(() => [] as string[])).filter((name) => /\.(event|json)$/.test(name)).sort().map((name) => join(where, name))));
  return all.flat();
}

async function sendWaiting(): Promise<void> {
  again = true;
  if (sending) return;
  sending = true;
  try {
    while (again) {
      again = false;
      for (const file of await waiting()) {
        const { key, version = 0, change, echo, used, record } = JSON.parse(await readFile(file, "utf8"));
        const sent = used ? JSON.stringify(used).replace(/[^ -~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) : "";
        const answer = await fetch("http://127.0.0.1:8787/events", {
          method: "POST",
          headers: { "content-type": "application/json", "bloodline-for": "storefront-warehouse", "idempotency-key": encodeURIComponent(key), "bloodline-version": String(version), ...(change ? { "bloodline-change": "1" } : {}), ...(echo ? { "bloodline-echo": "1" } : {}), ...(sent && sent.length < 6000 ? { "bloodline-used": sent } : {}) },
          body: JSON.stringify(record),
          signal: AbortSignal.timeout(5000),
        });
        if (answer.ok) {
          astray = false;
          await rm(file, { force: true });
        } else if (answer.status === 421) {
          // Another integration has the port: what is meant for this one waits here.
          if (!astray) console.error(`Not sent to Bloodline yet: ${await answer.text()}`);
          astray = true;
          return;
        } else if (answer.status < 500) {
          console.error(`Bloodline refused ${key}: ${answer.status} ${await answer.text()}`);
          await rename(file, `${file}.refused`);
        } else return;
      }
    }
  } catch {
    // Bloodline is down, or another process sent the file: the timer tries again.
  } finally {
    sending = false;
  }
}

setInterval(sendWaiting, 5000).unref();
setInterval(tellHeld, 60_000).unref();
void sendWaiting();
void tellHeld();
