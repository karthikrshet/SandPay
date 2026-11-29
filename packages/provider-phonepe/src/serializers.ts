// Engine entities → PhonePe v2 response bodies (order status, refund status, pay).
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { toOrderId, toRefundId, toTransactionId } from './ids.ts';

export type PhonePeState = 'PENDING' | 'COMPLETED' | 'FAILED';

/** Default order validity when the request has no expireAfter (seconds). */
export const DEFAULT_EXPIRE_AFTER = 1200;

const MODES: Record<PaymentMethod, string> = {
  upi: 'UPI_INTENT',
  card: 'CARD',
  netbanking: 'NET_BANKING',
  wallet: 'WALLET',
  emi: 'EMI',
  cardless_emi: 'CARDLESS_EMI',
  paylater: 'PAY_LATER',
  bank_transfer: 'BANK_TRANSFER',
  app: 'APP',
};

const UPI_MODES = { intent: 'UPI_INTENT', collect: 'UPI_COLLECT', qr: 'UPI_QR' } as const;

export const paymentMode = (payment: Payment): string => (payment.method === 'upi' ? UPI_MODES[payment.upiFlow ?? 'intent'] : MODES[payment.method]);

/** UPI-style error codes PhonePe reports in detailedErrorCode. */
const DETAILED_CODES: Record<string, string> = {
  insufficient_funds: 'Z9',
  incorrect_pin: 'ZM',
  payment_cancelled: 'U69',
  bank_technical_error: 'U30',
  payment_timeout: 'U28',
};

export const expireAtMs = (order: Order): number => Number(order.meta?.expireAt ?? (order.createdAt + DEFAULT_EXPIRE_AFTER) * 1000);

export function paymentState(payment: Payment): PhonePeState {
  if (payment.status === 'created') return 'PENDING';
  if (payment.status === 'failed') return 'FAILED';
  return 'COMPLETED';
}

/** The order's root state: what merchants must rely on. */
export function orderState(order: Order, payments: readonly Payment[], nowMs: number): PhonePeState {
  if (order.status === 'paid') return 'COMPLETED';
  const latest = payments[0];
  if (latest?.status === 'created') return 'PENDING';
  if (latest?.status === 'failed') return 'FAILED';
  return nowMs >= expireAtMs(order) ? 'FAILED' : 'PENDING';
}

export function paymentDetail(payment: Payment) {
  const failed = payment.status === 'failed';
  return {
    paymentMode: paymentMode(payment),
    transactionId: toTransactionId(payment.id),
    timestamp: (payment.authorizedAt ?? payment.createdAt) * 1000,
    amount: payment.amount,
    state: paymentState(payment),
    ...(failed && { errorCode: 'PAYMENT_ERROR', detailedErrorCode: DETAILED_CODES[payment.error?.reason ?? ''] ?? 'U30' }),
  };
}

export function metaInfoOf(order: Order): Record<string, string> {
  try {
    return order.meta?.metaInfo ? (JSON.parse(order.meta.metaInfo) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** GET /checkout/v2/order/{merchantOrderId}/status. `payments` newest first. */
export function serializeOrderStatus(order: Order, payments: readonly Payment[], options: { details: boolean; nowMs: number; errorContext?: boolean }) {
  const state = orderState(order, payments, options.nowMs);
  const shown = options.details ? payments : payments.slice(0, 1);
  const latest = payments[0];
  const expired = state === 'FAILED' && latest?.status !== 'failed';
  return {
    orderId: toOrderId(order.id),
    state,
    amount: order.amount,
    expireAt: expireAtMs(order),
    metaInfo: metaInfoOf(order),
    ...(state === 'FAILED' && { errorCode: expired ? 'TXN_AUTO_FAILED' : 'PAYMENT_ERROR', detailedErrorCode: expired ? 'TIMED_OUT' : paymentDetail(latest as Payment).detailedErrorCode }),
    ...(state === 'FAILED' && options.errorContext && latest?.error && { errorContext: { errorCode: latest.error.reason.toUpperCase(), source: latest.error.source.toUpperCase(), stage: 'AUTHENTICATION', description: latest.error.description } }),
    paymentDetails: shown.map(paymentDetail),
  };
}

export function refundState(refund: Refund): PhonePeState {
  return refund.status === 'processed' ? 'COMPLETED' : refund.status === 'failed' ? 'FAILED' : 'PENDING';
}

/** GET /payments/v2/refund/{merchantRefundId}/status */
export function serializeRefundStatus(refund: Refund, order: Order, payment: Payment) {
  const state = refundState(refund);
  return {
    originalMerchantOrderId: order.receipt,
    amount: refund.amount,
    state,
    timestamp: (refund.processedAt ?? refund.createdAt) * 1000,
    refundId: toRefundId(refund.id),
    ...(state === 'FAILED' && { errorCode: 'REFUND_FAILED', detailedErrorCode: 'BANK_REJECTED' }),
    paymentDetails: [{ ...paymentDetail(payment), transactionId: toTransactionId(payment.id), state, amount: refund.amount }],
  };
}
