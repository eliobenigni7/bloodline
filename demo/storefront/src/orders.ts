import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { deliveryFee, findDiscount, findProduct } from './catalog.ts';
import type { CheckoutRequest, Order, OrderChange, OrderLine } from './types.ts';

const db = new DatabaseSync(process.env.DATABASE_PATH ?? 'orders.db');
db.exec(`CREATE TABLE IF NOT EXISTS orders (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL
)`);

const nextSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM orders');
const insert = db.prepare('INSERT INTO orders (seq, id, data) VALUES (?, ?, ?)');
const select = db.prepare('SELECT data FROM orders WHERE id = ?');

export async function createPaidOrder(request: CheckoutRequest): Promise<Order> {
  const lines = request.lines.map(({ sku, quantity }): OrderLine => {
    const product = findProduct(sku)!;
    return {
      productId: product.id,
      sku,
      title: product.title,
      quantity,
      unitPriceCents: product.priceCents,
      unitWeightGrams: product.weightGrams,
    };
  });

  const subtotalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);
  const percent = request.discountCode ? findDiscount(request.discountCode)! : 0;
  const discountCents = Math.round((subtotalCents * percent) / 100);
  const goodsCents = subtotalCents - discountCents;
  const deliveryFeeCents = deliveryFee(request.deliveryMethod, request.deliveryAddress.country, goodsCents);

  const { capturedAt, ...payment } = request.payment;
  const now = new Date();
  const seq = nextSeq.get()!.seq as number;

  const order: Order = {
    id: randomUUID(),
    orderNumber: `BL-${now.getFullYear()}-${String(seq).padStart(6, '0')}`,
    status: 'paid',
    customer: { id: `cus_${randomUUID().slice(0, 8)}`, ...request.customer },
    deliveryAddress: request.deliveryAddress,
    billingAddress: request.billingAddress ?? request.deliveryAddress,
    deliveryMethod: request.deliveryMethod,
    lines,
    currency: 'EUR',
    subtotalCents,
    discountCents,
    deliveryFeeCents,
    totalCents: goodsCents + deliveryFeeCents,
    payment,
    deliveryNote: request.deliveryNote,
    giftMessage: request.giftMessage,
    createdAt: now.getTime(),
    paidAt: (capturedAt ? new Date(capturedAt) : now).toISOString(),
  };

  insert.run(seq, order.id, JSON.stringify(order));
  await onOrderPaid(order);
  return order;
}

/** Runs once for every order, right after it has been paid and saved. */
export async function onOrderPaid(order: Order): Promise<void> {
  console.log(`order ${order.orderNumber} paid: ${(order.totalCents / 100).toFixed(2)} ${order.currency}`);
}

export function getOrder(id: string): Order | undefined {
  const row = select.get(id);
  return row && (JSON.parse(row.data as string) as Order);
}

const update = db.prepare('UPDATE orders SET data = ? WHERE id = ?');

export async function changeOrder(id: string, change: OrderChange): Promise<Order | undefined> {
  const order = getOrder(id);
  if (!order) return undefined;
  order.status = change.status;
  update.run(JSON.stringify(order), id);
  return order;
}
