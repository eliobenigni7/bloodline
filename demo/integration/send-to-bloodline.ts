/* eslint-disable */
// Hands a record to Bloodline, which delivers it. Made by `bloodline make`; it needs Node 18 or later and nothing else.
// The record is written to a folder first, and leaves it when Bloodline has it: if Bloodline is down, it's sent later, also
// after a restart. Two processes of the same app can share the folder.
// Call it again with the same key whenever the record changes.
import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const folder = process.env.BLOODLINE_UNSENT ?? "bloodline-unsent";
let sending = false;
let again = false;
let last = 0;
const held = new Set<string>();
const ends = new WeakMap<object, Promise<boolean>>();

/** `trx` is the Knex transaction that saves the record, if there is one: the record goes when that is over, and only if it stays. */
export async function sendToBloodline(record: unknown, key: string, trx?: unknown): Promise<void> {
  if (!key || key === "undefined" || key === "null") {
    console.error("Not sent to Bloodline: the record has no id to tell it from the others");
    return;
  }
  const version = (last = Math.max(Date.now() * 1000, last + 1));
  const kept = stays(trx);
  try {
    const text = JSON.stringify({ key, version, record: await record });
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

// Whether what a Knex transaction saves stays, once it and those around it are over. Nothing when it's no transaction.
function stays(trx: any): Promise<boolean> | undefined {
  if (!trx?.executionPromise || typeof trx.rollback !== "function") return undefined;
  const known = ends.get(trx);
  if (known) return known;
  // Undone without an error, as after a preview, it ends like one that is kept.
  let undone = false;
  const rollback = trx.rollback;
  trx.rollback = (...why: unknown[]) => {
    undone = true;
    return rollback.apply(trx, why);
  };
  const around = stays(trx.parentTransaction) ?? true;
  const end: Promise<boolean> = trx.executionPromise.then(() => !undone && around, () => false);
  ends.set(trx, end);
  return end;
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
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    if (!name.endsWith(".held") || held.has(name)) continue;
    const from = await stat(join(folder, name)).catch(() => undefined);
    if (!from || Date.now() - from.mtimeMs < 600_000) continue;
    held.add(name);
    left.push(name);
  }
  if (left.length) console.error(`${left.length} records in ${folder} were NOT sent to Bloodline: the app stopped while it was saving them. Where the record is there after all, rename the file to end in .event; delete the others: ${left.slice(0, 5).join(", ")}${left.length > 5 ? " and the rest that end in .held" : ""}`);
}

async function sendWaiting(): Promise<void> {
  again = true;
  if (sending) return;
  sending = true;
  try {
    while (again) {
      again = false;
      for (const name of (await readdir(folder).catch(() => [])).sort()) {
        if (!/\.(event|json)$/.test(name)) continue;
        const file = join(folder, name);
        const { key, version = 0, record } = JSON.parse(await readFile(file, "utf8"));
        const answer = await fetch("http://127.0.0.1:8787/events", {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": encodeURIComponent(key), "bloodline-version": String(version) },
          body: JSON.stringify(record),
          signal: AbortSignal.timeout(5000),
        });
        if (answer.ok) {
          await rm(file, { force: true });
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
