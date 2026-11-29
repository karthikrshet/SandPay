// Indian gateways disagree on amount units: Razorpay and PhonePe send integer paise,
// Cashfree, PayU and Paytm send rupees as decimals ("100.50" or 100.5). These helpers
// convert at the edge so the engine only ever sees integer paise.
import type { Paise } from '@sandpay/core';

const RUPEES = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

/**
 * Parses rupees ("100", "100.5", 100.5) into paise without floating-point drift.
 * Returns null for anything that is not a non-negative amount with at most 2 decimals.
 */
export function rupeesToPaise(value: unknown): Paise | null {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  if (!RUPEES.test(text)) return null;
  const [whole = '0', fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Paise as a rupee number for JSON bodies (Cashfree's order_amount: 100.5). */
export const paiseToRupees = (amount: Paise): number => Number(paiseToRupeeString(amount));

/** Paise as a fixed two-decimal rupee string ("100.50"), as PayU and Paytm send it. */
export function paiseToRupeeString(amount: Paise): string {
  const rupees = Math.trunc(amount / 100);
  const paise = amount % 100;
  return `${rupees}.${String(paise).padStart(2, '0')}`;
}

/** "₹1,234.50" for hosted pages. */
export function formatInr(amount: Paise): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount / 100);
}
