// Engine entities → Cashfree response bodies (orders, payments, refunds).
import type { Order, Payment, Refund } from '@sandpay/core';
import { paiseToRupees } from '@sandpay/gateway-kit';
import { istTime, numericId, paymentGroup, paymentMethod, paymentStatus } from './format.ts';

export type OrderStatus = 'ACTIVE' | 'PAID' | 'EXPIRED' | 'TERMINATED';

/** Cashfree's default validity when order_expiry_time is not sent: 30 days. */
export const DEFAULT_EXPIRY_SECONDS = 30 * 24 * 3600;

interface Customer {
  customer_id: string;
  customer_phone: string;
  customer_email?: string;
  customer_name?: string;
}

const json = <T>(text: string | undefined, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

export const customerOf = (order: Order): Customer => json<Customer>(order.meta?.customer, { customer_id: 'unknown', customer_phone: '' });
export const tagsOf = (order: Order): Record<string, string> | null => json<Record<string, string> | null>(order.meta?.tags, null);
export const expiresAt = (order: Order): number => Number(order.meta?.expiresAt ?? order.createdAt + DEFAULT_EXPIRY_SECONDS);

export function orderStatus(order: Order, now: number): OrderStatus {
  if (order.status === 'paid') return 'PAID';
  if (order.meta?.terminated) return 'TERMINATED';
  return now >= expiresAt(order) ? 'EXPIRED' : 'ACTIVE';
}

export function serializeOrder(order: Order, now: number) {
  const customer = customerOf(order);
  return {
    cf_order_id: order.meta?.cfOrderId ?? numericId(order.id),
    created_at: istTime(order.createdAt),
    customer_details: { customer_id: customer.customer_id, customer_name: customer.customer_name ?? null, customer_email: customer.customer_email ?? null, customer_phone: customer.customer_phone, customer_uid: null },
    entity: 'order',
    order_amount: paiseToRupees(order.amount),
    order_currency: order.currency,
    order_expiry_time: istTime(expiresAt(order)),
    order_id: order.receipt,
    order_meta: { return_url: order.meta?.returnUrl ?? null, notify_url: order.meta?.notifyUrl ?? null, payment_methods: order.meta?.paymentMethods ?? null },
    order_note: order.meta?.note ?? null,
    order_splits: [],
    order_status: orderStatus(order, now),
    order_tags: tagsOf(order),
    payment_session_id: order.meta?.session ?? null,
    terminal_data: null,
  };
}

const MESSAGES: Record<string, string> = {
  SUCCESS: 'Transaction Success',
  PENDING: 'Transaction pending',
  USER_DROPPED: 'User dropped and did not complete the two factor authentication',
  VOID: 'Transaction voided',
};

export function serializePayment(payment: Payment, order: Order) {
  const status = paymentStatus(payment);
  const customer = customerOf(order);
  return {
    auth_id: status === 'SUCCESS' ? `${numericId(payment.id).slice(0, 6)}` : null,
    authorization: null,
    bank_reference: status === 'SUCCESS' ? numericId(`x_${payment.id}`).slice(0, 10) : null,
    cf_payment_id: numericId(payment.id),
    entity: 'payment',
    error_details:
      status === 'FAILED' || status === 'USER_DROPPED'
        ? { error_code: (payment.error?.reason ?? 'payment_failed').toUpperCase(), error_description: payment.error?.description ?? 'payment failed', error_reason: payment.error?.reason ?? 'payment_failed', error_source: payment.error?.source ?? 'customer', error_code_raw: null, error_description_raw: null, error_subcode_raw: null }
        : null,
    is_captured: payment.captured,
    order_amount: paiseToRupees(order.amount),
    order_id: order.receipt,
    payment_amount: paiseToRupees(payment.amount),
    payment_completion_time: status === 'PENDING' ? null : istTime(payment.capturedAt ?? payment.authorizedAt ?? payment.createdAt),
    payment_currency: payment.currency,
    payment_gateway_details: { gateway_name: 'CASHFREE', gateway_order_id: numericId(order.id), gateway_payment_id: numericId(payment.id), gateway_status_code: null, gateway_order_reference_id: null, gateway_settlement: 'CASHFREE' },
    payment_group: paymentGroup(payment),
    payment_message: MESSAGES[status] ?? payment.error?.description ?? 'Transaction failed',
    payment_method: paymentMethod(payment, customer.customer_phone || null),
    payment_offers: null,
    payment_status: status,
    payment_time: istTime(payment.createdAt),
  };
}

export type RefundStatus = 'SUCCESS' | 'PENDING' | 'CANCELLED' | 'ONHOLD';

export const refundStatus = (refund: Refund): RefundStatus => (refund.status === 'processed' ? 'SUCCESS' : refund.status === 'failed' ? 'CANCELLED' : 'PENDING');

export function serializeRefund(refund: Refund, order: Order) {
  const status = refundStatus(refund);
  return {
    cf_payment_id: numericId(refund.paymentId),
    cf_refund_id: numericId(refund.id),
    created_at: istTime(refund.createdAt),
    entity: 'refund',
    metadata: null,
    order_id: order.receipt,
    processed_at: refund.processedAt ? istTime(refund.processedAt) : null,
    refund_amount: paiseToRupees(refund.amount),
    refund_arn: status === 'SUCCESS' ? `ARN${numericId(refund.id)}` : null,
    refund_charge: 0,
    refund_currency: refund.currency,
    refund_id: refund.receipt,
    refund_mode: refund.speedRequested === 'optimum' ? 'INSTANT' : 'STANDARD',
    refund_note: typeof refund.notes.note === 'string' ? refund.notes.note : null,
    refund_speed: { requested: refund.speedRequested === 'optimum' ? 'INSTANT' : 'STANDARD', accepted: refund.speedRequested === 'optimum' ? 'INSTANT' : 'STANDARD', processed: status === 'SUCCESS' ? (refund.speedProcessed === 'instant' ? 'INSTANT' : 'STANDARD') : null, message: null },
    refund_splits: [],
    refund_status: status,
    refund_type: 'MERCHANT_INITIATED',
    status_description: status === 'SUCCESS' ? 'Refund processed successfully' : status === 'CANCELLED' ? 'Refund was rejected by the bank' : 'In Progress',
  };
}
