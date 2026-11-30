// Engine entities → Stripe objects (PaymentIntent, Checkout Session, Refund, Charge).
// Amounts are in the smallest currency unit; currencies are lowercase ISO codes.
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { hmacSha256Hex } from '@sandpay/gateway-kit';

const tail = (id: string) => id.slice(id.indexOf('_') + 1);
export const paymentIntentId = (order: Order): string => `pi_3SP${tail(order.id)}`;
export const sessionId = (order: Order): string => `cs_test_a1${tail(order.id)}`;
export const chargeId = (payment: Payment): string => `ch_3SP${tail(payment.id)}`;
export const refundId = (refund: Refund): string => `re_3SP${tail(refund.id)}`;
export const clientSecret = (order: Order): string => `${paymentIntentId(order)}_secret_${hmacSha256Hex(order.id, 'sandpay-stripe').slice(0, 25)}`;

export type IntentStatus = 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'succeeded' | 'canceled';

const TYPES: Record<PaymentMethod, string> = { upi: 'upi', card: 'card', netbanking: 'netbanking', wallet: 'paypal', emi: 'card', cardless_emi: 'card', paylater: 'klarna', bank_transfer: 'customer_balance', app: 'link' };
const lower = (c: string) => c.toLowerCase();
const metadata = (order: Order): Record<string, string> => {
  try {
    return JSON.parse(order.meta?.metadata ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
};

export function intentStatus(order: Order, payments: readonly Payment[]): IntentStatus {
  if (payments.some((p) => p.captured)) return 'succeeded';
  if (order.meta?.canceled) return 'canceled';
  const latest = payments[0];
  if (latest && (latest.status === 'created' || latest.status === 'authorized')) return 'processing';
  if (order.meta?.confirmed && !latest) return order.meta.kind === 'session' ? 'requires_payment_method' : 'requires_action';
  return 'requires_payment_method';
}

export function lastPaymentError(payment: Payment | undefined) {
  if (payment?.status !== 'failed') return null;
  const declined = payment.error?.reason !== 'payment_cancelled';
  return {
    type: declined ? 'card_error' : 'invalid_request_error',
    code: declined ? 'card_declined' : 'payment_intent_authentication_failure',
    decline_code: declined ? 'generic_decline' : undefined,
    message: payment.error?.description ?? 'Your card was declined.',
    payment_method: { id: `pm_${tail(payment.id)}`, object: 'payment_method', type: TYPES[payment.method] },
  };
}

export function serializeIntent(order: Order, payments: readonly Payment[], payUrl: string) {
  const status = intentStatus(order, payments);
  const paid = payments.find((p) => p.captured);
  const latest = paid ?? payments[0];
  return {
    id: paymentIntentId(order),
    object: 'payment_intent',
    amount: order.amount,
    amount_capturable: 0,
    amount_received: paid?.amount ?? 0,
    canceled_at: order.meta?.canceled ? Number(order.meta.canceled) : null,
    cancellation_reason: order.meta?.cancellation_reason ?? null,
    capture_method: 'automatic',
    client_secret: clientSecret(order),
    confirmation_method: 'automatic',
    created: order.createdAt,
    currency: lower(order.currency),
    customer: null,
    description: order.meta?.description ?? null,
    last_payment_error: status === 'requires_payment_method' ? lastPaymentError(payments[0]) : null,
    latest_charge: latest ? chargeId(latest) : null,
    livemode: false,
    metadata: metadata(order),
    next_action: status === 'requires_action' ? { type: 'redirect_to_url', redirect_to_url: { url: payUrl, return_url: order.meta?.return_url ?? null } } : null,
    payment_method: latest ? `pm_${tail(latest.id)}` : null,
    payment_method_types: (order.meta?.payment_method_types ?? 'card').split(','),
    receipt_email: order.meta?.email ?? null,
    status,
  };
}

export function serializeSession(order: Order, payments: readonly Payment[], url: string, now: number) {
  const paid = payments.some((p) => p.captured);
  const expiresAt = order.createdAt + 24 * 3600;
  const expired = !!order.meta?.canceled || (!paid && now > expiresAt);
  return {
    id: sessionId(order),
    object: 'checkout.session',
    amount_subtotal: order.amount,
    amount_total: order.amount,
    cancel_url: order.meta?.cancel_url ?? null,
    client_reference_id: order.meta?.client_reference_id ?? null,
    created: order.createdAt,
    currency: lower(order.currency),
    customer_email: order.meta?.email ?? null,
    expires_at: expiresAt,
    livemode: false,
    metadata: metadata(order),
    mode: 'payment',
    payment_intent: paymentIntentId(order),
    payment_method_types: (order.meta?.payment_method_types ?? 'card').split(','),
    payment_status: paid ? 'paid' : 'unpaid',
    status: paid ? 'complete' : expired ? 'expired' : 'open',
    success_url: order.meta?.success_url ?? null,
    url: paid || expired ? null : url,
  };
}

export const refundStatus = (refund: Refund): string => (refund.status === 'processed' ? 'succeeded' : refund.status === 'failed' ? 'failed' : 'pending');

export function serializeRefund(refund: Refund, order: Order, payment: Payment) {
  return {
    id: refundId(refund),
    object: 'refund',
    amount: refund.amount,
    charge: chargeId(payment),
    created: refund.createdAt,
    currency: lower(refund.currency),
    metadata: refund.notes ?? {},
    payment_intent: paymentIntentId(order),
    reason: refund.notes?.reason ?? null,
    status: refundStatus(refund),
    ...(refund.status === 'failed' && { failure_reason: 'unknown' }),
  };
}

export function serializeCharge(order: Order, payment: Payment) {
  return {
    id: chargeId(payment),
    object: 'charge',
    amount: payment.amount,
    amount_captured: payment.captured ? payment.amount : 0,
    amount_refunded: payment.amountRefunded,
    captured: payment.captured,
    created: payment.createdAt,
    currency: lower(payment.currency),
    livemode: false,
    paid: payment.captured,
    payment_intent: paymentIntentId(order),
    refunded: payment.captured && payment.amountRefunded >= payment.amount,
    status: payment.captured ? 'succeeded' : payment.status === 'failed' ? 'failed' : 'pending',
  };
}
