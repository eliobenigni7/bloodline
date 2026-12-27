import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { VAT_CODES } from './types.ts';
import type { InvoiceDraft, InvoiceDraftInput } from './types.ts';
import { validateDraft } from './validate.ts';

const PORT = Number(process.env.PORT ?? 3002);
const MAX_BODY = 1_000_000;

const db = new DatabaseSync(process.env.FATTURAUFFICIO_DB ?? 'fatturaufficio.db');
db.exec(`CREATE TABLE IF NOT EXISTS invoice_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL,
  vat_cents INTEGER NOT NULL,
  body TEXT NOT NULL
)`);

interface Row { id: number; received_at: string; vat_cents: number; body: string }

function toDraft(row: Row): InvoiceDraft {
  return {
    id: row.id,
    status: 'draft',
    ...(JSON.parse(row.body) as InvoiceDraftInput),
    vatCents: row.vat_cents,
    receivedAt: row.received_at,
  };
}

function findDraft(id: number): InvoiceDraft | undefined {
  const row = db.prepare('SELECT * FROM invoice_drafts WHERE id = ?').get(id) as unknown as Row | undefined;
  return row && toDraft(row);
}

/** Every call makes a new draft; the accountant numbers and sends them from the desk. */
function createDraft(input: InvoiceDraftInput): InvoiceDraft {
  const vatCents = Math.round((input.taxableCents * VAT_CODES[input.vatCode].rate) / 100);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO invoice_drafts (received_at, vat_cents, body) VALUES (?, ?, ?)')
    .run(new Date().toISOString(), vatCents, JSON.stringify(input));
  return findDraft(Number(lastInsertRowid))!;
}

function send(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  return size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8');
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');

  if (req.method === 'GET' && pathname === '/health') return send(res, 200, { status: 'ok' });

  if (pathname === '/invoice-drafts') {
    if (req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM invoice_drafts ORDER BY id DESC').all() as unknown as Row[];
      return send(res, 200, rows.map(toDraft));
    }
    if (req.method === 'POST') {
      const raw = await readBody(req);
      if (raw === null) return send(res, 413, { error: 'body too large' });
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(res, 400, { error: 'body is not valid JSON' });
      }
      const result = validateDraft(body);
      if (!result.ok) return send(res, 422, { errors: result.errors });
      return send(res, 201, createDraft(result.value));
    }
    return send(res, 405, { error: 'method not allowed' });
  }

  const match = /^\/invoice-drafts\/(\d+)$/.exec(pathname);
  if (req.method === 'GET' && match) {
    const draft = findDraft(Number(match[1]));
    return draft ? send(res, 200, draft) : send(res, 404, { error: 'draft not found' });
  }
  send(res, 404, { error: 'not found' });
}

createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: 'internal error' });
  });
}).listen(PORT, '127.0.0.1', () => console.log(`fatturaufficio on http://127.0.0.1:${PORT}`));
