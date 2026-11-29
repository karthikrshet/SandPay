// Cashfree wire formats: numeric ids, IST timestamps, payment groups and method objects.
import type { Payment, PaymentMethod } from '@sandpay/core';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Cashfree ids are numbers; SandPay derives a stable 10-digit one from the engine id. */
export function numericId(id: string): string {
  const suffix = id.slice(id.indexOf('_') + 1);
  let value = 0n;
  for (const char of suffix) value = (value * 62n + BigInt(Math.max(0, ALPHABET.indexOf(char)))) % 9_000_000_000n;
  return String(1_000_000_000n + value);
}

/** "2026-11-29T23:59:01+05:30": Cashfree reports times in IST with an offset. */
export function istTime(unixSeconds: number): string {
  const shifted = new Date((unixSeconds + 19_800) * 1000).toISOString().slice(0, 19);
  return `${shifted}+05:30`;
}

export type CashfreePaymentStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'USER_DROPPED' | 'NOT_ATTEMPTED' | 'VOID' | 'CANCELLED';

export function paymentStatus(payment: Payment): CashfreePaymentStatus {
  switch (payment.status) {
    case 'created':
      return 'PENDING';
    case 'failed':
      return payment.error?.reason === 'payment_cancelled' ? 'USER_DROPPED' : 'FAILED';
    case 'refunded':
      // Released before capture is a void; refunded after capture is still a successful payment.
      return payment.capturedAt === null ? 'VOID' : 'SUCCESS';
    default:
      return 'SUCCESS';
  }
}

const CARD_GROUP = { credit: 'credit_card', debit: 'debit_card', prepaid: 'prepaid_card' } as const;

export function paymentGroup(payment: Payment): string {
  const groups: Record<PaymentMethod, string> = {
    upi: 'upi',
    card: CARD_GROUP[payment.cardType ?? 'credit'],
    netbanking: 'net_banking',
    wallet: 'wallet',
    emi: payment.cardType === 'debit' ? 'debit_card_emi' : 'credit_card_emi',
    cardless_emi: 'cardless_emi',
    paylater: 'pay_later',
    bank_transfer: 'bank_transfer',
    app: 'app',
  };
  return groups[payment.method];
}

const UPI_CHANNEL = { intent: 'link', collect: 'collect', qr: 'qrcode' } as const;
const BANK_CODES: Record<string, number> = { HDFC: 3021, ICIC: 3022, SBIN: 3044, UTIB: 3003, KKBK: 3032, YESB: 3058, PUNB_R: 3038, BARB_R: 3005, IDFB: 3071, INDB: 3028 };

export function paymentMethod(payment: Payment, phone: string | null): Record<string, Record<string, unknown>> {
  const card = { channel: 'link', card_number: 'XXXXXXXXXXXX1111', card_network: (payment.cardNetwork ?? 'Visa').toLowerCase(), card_type: CARD_GROUP[payment.cardType ?? 'credit'], card_bank_name: 'HDFC Bank', card_country: 'IN' };
  switch (payment.method) {
    case 'upi':
      return { upi: { channel: UPI_CHANNEL[payment.upiFlow ?? 'intent'], upi_id: payment.vpa } };
    case 'card':
      return { card };
    case 'emi':
      return { card_emi: { ...card, emi_tenure: payment.emiMonths ?? 3 } };
    case 'netbanking':
      return { netbanking: { channel: 'link', netbanking_bank_code: BANK_CODES[payment.bank ?? ''] ?? 3021, netbanking_bank_name: payment.bank } };
    case 'wallet':
      return { app: { channel: 'link', provider: payment.wallet, phone } };
    case 'cardless_emi':
      return { cardless_emi: { channel: 'link', provider: payment.provider, phone, emi_tenure: payment.emiMonths ?? 3 } };
    case 'paylater':
      return { pay_later: { channel: 'link', provider: payment.provider, phone } };
    case 'bank_transfer':
      return { banktransfer: { channel: String(payment.notes.transfer_mode ?? 'IMPS'), banktransfer_bank_name: payment.bank } };
    case 'app':
      return { app: { channel: 'link', provider: payment.provider, phone } };
  }
}
