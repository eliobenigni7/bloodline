import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { InvalidCheckout, parseChange, parseCheckout } from './checkout.ts';
import { changeOrder, createPaidOrder, getOrder } from './orders.ts';

const PORT = Number(process.env.PORT ?? 3001);
const MAX_BODY_BYTES = 100_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new InvalidCheckout('body is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InvalidCheckout('body is not valid JSON');
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');

  if (req.method === 'GET' && pathname === '/health') return send(res, 200, { status: 'ok' });

  if (req.method === 'POST' && pathname === '/checkout') {
    const order = await createPaidOrder(parseCheckout(await readJson(req)));
    return send(res, 201, order);
  }

  const match = pathname.match(/^\/orders\/([\w-]+)$/);
  if (req.method === 'GET' && match) {
    const order = getOrder(match[1]);
    return order ? send(res, 200, order) : send(res, 404, { error: 'order not found' });
  }
  if (req.method === 'PATCH' && match) {
    const order = await changeOrder(match[1], parseChange(await readJson(req)));
    return order ? send(res, 200, order) : send(res, 404, { error: 'order not found' });
  }

  send(res, 404, { error: 'not found' });
}

createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    if (error instanceof InvalidCheckout) return send(res, 400, { error: error.message });
    console.error(error);
    send(res, 500, { error: 'internal error' });
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Bottega Levante on http://127.0.0.1:${PORT}`));
