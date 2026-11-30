// PayPal-style ids: 17 upper-case alphanumerics, derived from engine ids so they are stable.
import { createHash } from 'node:crypto';
import type { Order, Payment, Refund } from '@sandpay/core';

const ALPHABET = '0123456789ABCDEFGHJKLMNPRSTUVWXY';
export function paypalId(seed: string, length = 17): string {
  const bytes = createHash('sha256').update(seed).digest();
  return Array.from(bytes.subarray(0, length), (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export const paypalOrderId = (order: Order): string => paypalId(`order:${order.id}`);
export const captureId = (payment: Payment): string => paypalId(`capture:${payment.id}`);
export const refundId = (refund: Refund): string => paypalId(`refund:${refund.id}`);
export const payerId = (order: Order): string => paypalId(`payer:${order.id}`, 13);
