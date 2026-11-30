// Engine entities → Juspay order status bodies.
import type { Order, Payment, PaymentMethod } from '@sandpay/core';
import { numericId, paiseToRupees } from '@sandpay/gateway-kit';

export const STATUS_IDS = { NEW: 10, CHARGED: 21, JUSPAY_DECLINED: 22, PENDING_VBV: 23, AUTHENTICATION_FAILED: 26, AUTHORIZATION_FAILED: 27, AUTHORIZING: 28 } as const;
export type JuspayStatus = keyof typeof STATUS_IDS;

export function orderStatus(order: Order, payment: Payment | undefined): JuspayStatus {
  if (order.status === 'paid') return 'CHARGED';
  if (!payment) return 'NEW';
  if (payment.status === 'created') return 'PENDING_VBV';
  if (payment.status === 'authorized') return 'AUTHORIZING';
  if (payment.status === 'failed') return payment.error?.reason === 'payment_cancelled' || payment.error?.reason === 'incorrect_pin' ? 'AUTHENTICATION_FAILED' : 'AUTHORIZATION_FAILED';
  return 'CHARGED';
}

const METHOD_TYPES: Record<PaymentMethod, string> = { upi: 'UPI', card: 'CARD', netbanking: 'NB', wallet: 'WALLET', emi: 'CARD', cardless_emi: 'CONSUMER_FINANCE', paylater: 'CONSUMER_FINANCE', bank_transfer: 'NB', app: 'WALLET' };

const iso = (s: number) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');

export const juspayId = (order: Order): string => `ordeh_${order.id.slice(6)}`;

/** GET /orders/:order_id (and the order inside webhooks). */
export function serializeOrder(order: Order, payments: readonly Payment[], refunds: readonly { receipt: string | null; status: string; amount: number; createdAt: number; id: string }[], merchantId: string) {
  const payment = payments.find((p) => p.captured) ?? payments[0];
  const status = orderStatus(order, payment);
  const refunded = refunds.reduce((sum, r) => sum + (r.status === 'failed' ? 0 : r.amount), 0);
  return {
    id: juspayId(order),
    order_id: order.receipt,
    merchant_id: merchantId,
    customer_id: order.meta?.customer_id ?? null,
    customer_email: order.meta?.customer_email ?? null,
    customer_phone: order.meta?.customer_phone ?? null,
    product_id: '',
    status,
    status_id: STATUS_IDS[status],
    amount: paiseToRupees(order.amount),
    currency: order.currency,
    effective_amount: paiseToRupees(order.amount),
    date_created: iso(order.createdAt),
    return_url: order.meta?.return_url ?? '',
    refunded: refunded > 0 && refunded >= (payment?.amount ?? Infinity),
    amount_refunded: paiseToRupees(refunded),
    txn_id: payment ? `${merchantId}-${order.receipt ?? ''}-1` : null,
    txn_uuid: payment ? `eul${numericId(payment.id, 12)}` : null,
    payment_method_type: payment ? METHOD_TYPES[payment.method] : null,
    payment_method: payment ? (payment.method === 'upi' ? 'UPI' : (payment.cardNetwork?.toUpperCase() ?? payment.bank ?? payment.wallet?.toUpperCase() ?? payment.provider?.toUpperCase() ?? payment.method.toUpperCase())) : null,
    bank_error_code: payment?.status === 'failed' ? (payment.error?.reason ?? '') : '',
    bank_error_message: payment?.status === 'failed' ? (payment.error?.description ?? '') : '',
    gateway_id: 100,
    refunds: refunds.map((r) => ({
      id: `rfnd_${r.id.slice(5)}`,
      unique_request_id: r.receipt,
      ref: r.status === 'processed' ? numericId(`arn_${r.id}`, 12) : null,
      amount: paiseToRupees(r.amount),
      created: iso(r.createdAt),
      status: r.status === 'processed' ? 'SUCCESS' : r.status === 'failed' ? 'FAILURE' : 'PENDING',
      sent_to_gateway: true,
      initiated_by: 'API',
    })),
  };
}
