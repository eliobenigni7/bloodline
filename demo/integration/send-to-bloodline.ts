/* eslint-disable */
// Hands a record to Bloodline, which delivers it. Made by `bloodline make`; it needs Node 18 or later and nothing else.
// The record is written to a folder first, and leaves it when Bloodline has it: if Bloodline is down, it's sent later, also
// after a restart. Two processes of the same app can share the folder.
// Call it again with the same key whenever the record changes.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const folder = process.env.BLOODLINE_UNSENT ?? "bloodline-unsent";
let sending = false;
let again = false;
let last = 0;

export async function sendToBloodline(record: unknown, key: string): Promise<void> {
  if (!key || key === "undefined" || key === "null") {
    console.error("Not sent to Bloodline: the record has no id to tell it from the others");
    return;
  }
  const version = (last = Math.max(Date.now() * 1000, last + 1));
  try {
    const text = JSON.stringify({ key, version, record });
    // People's data doesn't belong in version control.
    if (await mkdir(folder, { recursive: true })) await writeFile(join(folder, ".gitignore"), "*\n");
    const file = join(folder, `${version}-${randomUUID()}`);
    const part = `${file}.part`;
    await writeFile(part, text, { flush: true });
    await rename(part, `${file}.event`);
    void sendWaiting();
  } catch (error) {
    // The record is saved already, so the app goes on: its own work must not fail for this.
    console.error(`Bloodline couldn't keep ${key}, so it was NOT sent`, error);
  }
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
void sendWaiting();
