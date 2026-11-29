// upi:// intent links (the NPCI deep-link spec): what a "Pay with UPI app" button opens
// on a phone, and what a UPI QR code encodes.
import type { Paise } from '@sandpay/core';
import { isValidVpa } from './vpa.ts';

export interface UpiIntentInput {
  /** Payee VPA (pa). */
  payeeVpa: string;
  /** Payee name (pn). */
  payeeName: string;
  amount: Paise;
  /** Transaction reference (tr), the gateway's id for this attempt. */
  reference: string;
  /** Note shown in the UPI app (tn). */
  note?: string;
  /** Merchant category code (mc). */
  merchantCode?: string;
}

const formatAmount = (amount: Paise): string => `${Math.trunc(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;

/** Builds upi://pay?pa=…&pn=…&am=…&cu=INR&tr=…; values are percent-encoded. */
export function buildUpiIntent(input: UpiIntentInput): string {
  if (!isValidVpa(input.payeeVpa)) throw new Error('payee VPA is not valid');
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new Error('amount must be a positive integer in paise');
  const params: [string, string][] = [
    ['pa', input.payeeVpa.trim().toLowerCase()],
    ['pn', input.payeeName],
    ['am', formatAmount(input.amount)],
    ['cu', 'INR'],
    ['tr', input.reference],
  ];
  if (input.note) params.push(['tn', input.note.slice(0, 80)]);
  if (input.merchantCode) params.push(['mc', input.merchantCode]);
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export interface ParsedUpiIntent {
  payeeVpa: string;
  payeeName: string;
  amount: Paise | null;
  reference: string | null;
  note: string | null;
}

/** Parses an intent back (the hosted page's "scan with a phone" simulator uses it). */
export function parseUpiIntent(uri: string): ParsedUpiIntent | null {
  if (!uri.startsWith('upi://pay?')) return null;
  const params = new URLSearchParams(uri.slice('upi://pay?'.length));
  const payeeVpa = params.get('pa');
  if (!payeeVpa || !isValidVpa(payeeVpa)) return null;
  const am = params.get('am');
  const amount = am && /^\d+(\.\d{1,2})?$/.test(am) ? Math.round(Number(am) * 100) : null;
  return { payeeVpa, payeeName: params.get('pn') ?? '', amount, reference: params.get('tr'), note: params.get('tn') };
}

/** Deep links for specific apps, for the "open in app" buttons. */
export const APP_SCHEMES: Readonly<Record<string, string>> = {
  phonepe: 'phonepe://pay?',
  gpay: 'tez://upi/pay?',
  paytm: 'paytmmp://pay?',
  bhim: 'upi://pay?',
};

export function appIntent(app: keyof typeof APP_SCHEMES, intent: string): string {
  const scheme = APP_SCHEMES[app] ?? 'upi://pay?';
  return scheme + intent.slice('upi://pay?'.length);
}
