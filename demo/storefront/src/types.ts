/** ISO 3166-1 alpha-2 codes of the countries we sell to. */
export type CountryCode = 'IT' | 'FR' | 'DE' | 'AT' | 'CH';

/**
 * standard: 3 to 5 working days
 * express:  next working day
 * pickup:   the customer collects the order at our shop in Vicenza, nothing is sent
 */
export type DeliveryMethod = 'standard' | 'express' | 'pickup';

export type PaymentMethod = 'card' | 'paypal';

/** The account that placed the order. */
export interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  /** E.164, e.g. +393471234567 */
  phone?: string;
}

export interface Address {
  firstName: string;
  lastName: string;
  company?: string;
  street: string;
  /** Missing for places that have no number. */
  houseNumber?: string;
  /** Staircase, floor, "c/o" and the like. */
  addressLine2?: string;
  city: string;
  postalCode: string;
  /** Two-letter province, Italian addresses only. */
  province?: string;
  country: CountryCode;
}

export interface OrderLine {
  /** Database key of the product. */
  productId: string;
  /** Article code, the one printed on our labels. */
  sku: string;
  title: string;
  quantity: number;
  /** List price of one piece, VAT included. */
  unitPriceCents: number;
  /** One piece in its box. */
  unitWeightGrams: number;
}

export interface Payment {
  method: PaymentMethod;
  /** Id given by the payment provider. */
  transactionId: string;
}

export interface Order {
  id: string;
  /** What the customer sees in emails and quotes on the phone, e.g. BL-2026-000042 */
  orderNumber: string;
  status: 'paid' | 'shipped';
  customer: Customer;
  /** For pickup orders this is only the customer's home address. */
  deliveryAddress: Address;
  /** Who the receipt or invoice is made out to. */
  billingAddress: Address;
  deliveryMethod: DeliveryMethod;
  lines: OrderLine[];
  currency: 'EUR';
  /** Sum of the lines at list price. All amounts include VAT. */
  subtotalCents: number;
  /** Taken off the subtotal, 0 without a discount code. */
  discountCents: number;
  deliveryFeeCents: number;
  /** What was charged: subtotal - discount + delivery fee. */
  totalCents: number;
  payment: Payment;
  /** Directions the customer leaves for whoever delivers, e.g. "ring twice". */
  deliveryNote?: string;
  /** Printed on the card we put inside gift boxes. */
  giftMessage?: string;
  /** When the order was saved here, epoch milliseconds. */
  createdAt: number;
  /** When the payment was captured, ISO 8601 in UTC. */
  paidAt: string;
}

/** Body of PATCH /orders/:id. */
export interface OrderChange {
  status: Order['status'];
}

/** Body of POST /checkout. */
export interface CheckoutRequest {
  customer: Omit<Customer, 'id'>;
  deliveryAddress: Address;
  billingAddress?: Address;
  deliveryMethod: DeliveryMethod;
  lines: { sku: string; quantity: number }[];
  discountCode?: string;
  deliveryNote?: string;
  giftMessage?: string;
  payment: Payment & { capturedAt?: string };
}
