import { SERIES, VAT_CODES, WORK_KINDS } from './types.ts';
import type { InvoiceDraftInput } from './types.ts';

type Dict = Record<string, unknown>;
export type Result = { ok: true; value: InvoiceDraftInput } | { ok: false; errors: string[] };

/** Labour and each material row are rounded to the cent on their own (half up), then added. */
export function computeTaxable(d: Pick<InvoiceDraftInput, 'labour' | 'materials' | 'callOutCents'>): number {
  const labour = Math.round((d.labour.minutes * d.labour.hourlyRateCents) / 60);
  const materials = d.materials.reduce((sum, m) => {
    const thousandths = Math.round(m.quantity * 1000);
    return sum + Math.round((thousandths * m.unitPriceCents * (100 - (m.discountPercent ?? 0))) / 100_000);
  }, 0);
  return labour + d.callOutCents + materials;
}

function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

export function validateDraft(body: unknown): Result {
  const errors: string[] = [];

  function object(value: unknown, path: string, allowed: string[]): Dict {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      errors.push(`${path || 'body'}: must be an object`);
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) errors.push(`${path ? `${path}.` : ''}${key}: unknown field`);
    }
    return value as Dict;
  }
  function text(value: unknown, path: string, max: number, pattern?: RegExp): void {
    if (typeof value !== 'string' || value.trim() === '') errors.push(`${path}: must be a non-empty string`);
    else if (value !== value.trim()) errors.push(`${path}: must not start or end with spaces`);
    else if (value.length > max) errors.push(`${path}: at most ${max} characters`);
    else if (pattern && !pattern.test(value)) errors.push(`${path}: wrong format`);
  }
  function whole(value: unknown, path: string, min: number, max = 100_000_000): void {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      errors.push(`${path}: must be a whole number from ${min} to ${max}`);
    }
  }
  function code(value: unknown, path: string, table: object): void {
    if (typeof value !== 'string' || !Object.hasOwn(table, value)) {
      errors.push(`${path}: must be one of ${Object.keys(table).join(', ')}`);
    }
  }
  function day(value: unknown, path: string): void {
    if (typeof value !== 'string' || !isDay(value)) errors.push(`${path}: must be a date, YYYY-MM-DD`);
  }

  const d = object(body, '', [
    'series', 'supportingDoc', 'clientOrder', 'workKind', 'performedOn', 'payBy', 'vatCode',
    'billTo', 'labour', 'callOutCents', 'materials', 'taxableCents',
  ]);
  code(d.series, 'series', SERIES);
  text(d.supportingDoc, 'supportingDoc', 30);
  if (d.clientOrder !== undefined) text(d.clientOrder, 'clientOrder', 30);
  code(d.workKind, 'workKind', WORK_KINDS);
  day(d.performedOn, 'performedOn');
  day(d.payBy, 'payBy');
  if (typeof d.performedOn === 'string' && typeof d.payBy === 'string' && d.payBy < d.performedOn) {
    errors.push('payBy: must not be before performedOn');
  }
  code(d.vatCode, 'vatCode', VAT_CODES);

  const billTo = object(d.billTo, 'billTo', ['holder', 'taxCode', 'sdiCode', 'addressLine', 'zip', 'city']);
  text(billTo.holder, 'billTo.holder', 90);
  if (billTo.taxCode !== undefined) text(billTo.taxCode, 'billTo.taxCode', 16, /^[A-Z0-9]{16}$/);
  if (billTo.sdiCode !== undefined) text(billTo.sdiCode, 'billTo.sdiCode', 7, /^[A-Z0-9]{7}$/);
  text(billTo.addressLine, 'billTo.addressLine', 80);
  text(billTo.zip, 'billTo.zip', 5, /^\d{5}$/);
  text(billTo.city, 'billTo.city', 40);

  const labour = object(d.labour, 'labour', ['minutes', 'hourlyRateCents']);
  whole(labour.minutes, 'labour.minutes', 1);
  whole(labour.hourlyRateCents, 'labour.hourlyRateCents', 0);
  whole(d.callOutCents, 'callOutCents', 0);

  if (!Array.isArray(d.materials)) errors.push('materials: must be a list');
  else {
    d.materials.forEach((row: unknown, i: number) => {
      const at = `materials[${i}]`;
      const m = object(row, at, ['article', 'description', 'quantity', 'unitPriceCents', 'discountPercent']);
      text(m.article, `${at}.article`, 20);
      text(m.description, `${at}.description`, 80);
      const q = m.quantity;
      if (typeof q !== 'number' || !(q > 0) || Number(q.toFixed(3)) !== q) {
        errors.push(`${at}.quantity: must be a positive number with at most 3 decimals`);
      }
      whole(m.unitPriceCents, `${at}.unitPriceCents`, 0);
      if (m.discountPercent !== undefined) whole(m.discountPercent, `${at}.discountPercent`, 0, 100);
    });
  }
  whole(d.taxableCents, 'taxableCents', 1);
  if (errors.length > 0) return { ok: false, errors };

  const value = d as unknown as InvoiceDraftInput;
  const expected = computeTaxable(value);
  if (value.taxableCents !== expected) {
    return { ok: false, errors: [`taxableCents: is ${value.taxableCents}, the rows add up to ${expected}`] };
  }
  return { ok: true, value };
}
