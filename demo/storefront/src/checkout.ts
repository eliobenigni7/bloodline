import { findDiscount, findProduct } from './catalog.ts';
import type { Address, CheckoutRequest, OrderChange } from './types.ts';

export class InvalidCheckout extends Error {}

type Json = Record<string, unknown>;

const COUNTRIES = ['IT', 'FR', 'DE', 'AT', 'CH'] as const;
const DELIVERY_METHODS = ['standard', 'express', 'pickup'] as const;
const PAYMENT_METHODS = ['card', 'paypal'] as const;

function object(value: unknown, where: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidCheckout(`${where} must be an object`);
  }
  return value as Json;
}

function text(from: Json, key: string, where: string, max = 60): string {
  const value = from[key];
  if (typeof value !== 'string' || value.trim() === '') throw new InvalidCheckout(`${where}.${key} is required`);
  if (value.trim().length > max) throw new InvalidCheckout(`${where}.${key} is longer than ${max} characters`);
  return value.trim();
}

/** Empty form fields arrive as "" or null: they count as not given. */
function optionalText(from: Json, key: string, where: string, max = 60): string | undefined {
  const value = from[key];
  if (value === undefined || value === null || value === '') return undefined;
  return text(from, key, where, max);
}

function oneOf<T extends string>(from: Json, key: string, where: string, allowed: readonly T[]): T {
  const value = from[key];
  if (!allowed.includes(value as T)) throw new InvalidCheckout(`${where}.${key} must be one of ${allowed.join(', ')}`);
  return value as T;
}

function matching(value: string, pattern: RegExp, where: string): string {
  if (!pattern.test(value)) throw new InvalidCheckout(`${where} is not valid`);
  return value;
}

function address(value: unknown, where: string): Address {
  const a = object(value, where);
  const country = oneOf(a, 'country', where, COUNTRIES);
  const province = optionalText(a, 'province', where);
  if (country === 'IT' && !province) throw new InvalidCheckout(`${where}.province is required in Italy`);
  return {
    firstName: text(a, 'firstName', where, 30),
    lastName: text(a, 'lastName', where, 30),
    company: optionalText(a, 'company', where),
    street: text(a, 'street', where),
    houseNumber: optionalText(a, 'houseNumber', where, 10),
    addressLine2: optionalText(a, 'addressLine2', where),
    city: text(a, 'city', where),
    postalCode: matching(text(a, 'postalCode', where), /^\d{4,5}$/, `${where}.postalCode`),
    province: province && matching(province.toUpperCase(), /^[A-Z]{2}$/, `${where}.province`),
    country,
  };
}

function capturedAt(payment: Json): string | undefined {
  const value = optionalText(payment, 'capturedAt', 'payment');
  if (value === undefined) return undefined;
  if (Number.isNaN(Date.parse(value))) throw new InvalidCheckout('payment.capturedAt is not a date');
  return value;
}

export function parseCheckout(input: unknown): CheckoutRequest {
  const body = object(input, 'body');
  const customer = object(body.customer, 'customer');
  const payment = object(body.payment, 'payment');
  const phone = optionalText(customer, 'phone', 'customer')?.replace(/[\s.-]/g, '');
  const discountCode = optionalText(body, 'discountCode', 'body')?.toUpperCase();

  if (discountCode && findDiscount(discountCode) === undefined) {
    throw new InvalidCheckout(`unknown discount code ${discountCode}`);
  }
  if (!Array.isArray(body.lines) || body.lines.length === 0) throw new InvalidCheckout('lines must not be empty');

  return {
    customer: {
      firstName: text(customer, 'firstName', 'customer', 30),
      lastName: text(customer, 'lastName', 'customer', 30),
      email: matching(text(customer, 'email', 'customer', 100), /^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'customer.email'),
      phone: phone && matching(phone, /^\+[1-9]\d{7,14}$/, 'customer.phone'),
    },
    deliveryAddress: address(body.deliveryAddress, 'deliveryAddress'),
    billingAddress: body.billingAddress ? address(body.billingAddress, 'billingAddress') : undefined,
    deliveryMethod: oneOf(body, 'deliveryMethod', 'body', DELIVERY_METHODS),
    lines: body.lines.map((value, i) => {
      const line = object(value, `lines[${i}]`);
      const sku = text(line, 'sku', `lines[${i}]`);
      const quantity = line.quantity;
      if (!findProduct(sku)) throw new InvalidCheckout(`unknown sku ${sku}`);
      if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 99) {
        throw new InvalidCheckout(`lines[${i}].quantity must be between 1 and 99`);
      }
      return { sku, quantity: quantity as number };
    }),
    discountCode,
    deliveryNote: optionalText(body, 'deliveryNote', 'body', 120),
    giftMessage: optionalText(body, 'giftMessage', 'body', 200),
    payment: {
      method: oneOf(payment, 'method', 'payment', PAYMENT_METHODS),
      transactionId: text(payment, 'transactionId', 'payment'),
      capturedAt: capturedAt(payment),
    },
  };
}

export function parseChange(input: unknown): OrderChange {
  return { status: oneOf(object(input, 'body'), 'status', 'body', ['paid', 'shipped'] as const) };
}
