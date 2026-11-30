// Engine entities → Instamojo v2 payment requests, payments and refunds.
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { paiseToRupeeString } from '@sandpay/gateway-kit';

const iso = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString();

export const paymentId = (payment: Payment): string => `MOJO${payment.id.slice(4).padEnd(16, '0').slice(0, 16)}`;
export const refundId = (refund: Refund): string => `C${refund.id.slice(5).padEnd(10, '0').slice(0, 10)}`;

const INSTRUMENTS: Record<PaymentMethod, string> = { upi: 'UPI', card: 'CARD', netbanking: 'NETBANKING', wallet: 'WALLET', emi: 'EMI', cardless_emi: 'EMI', paylater: 'PAYLATER', bank_transfer: 'NETBANKING', app: 'WALLET' };

export function serializeRequest(order: Order, payments: readonly Payment[], base: string) {
  const m = order.meta ?? {};
  return {
    id: order.receipt,
    user: `${base}/v2/users/sandpay/`,
    phone: m.phone ?? null,
    email: m.email ?? null,
    buyer_name: m.buyer_name ?? null,
    amount: paiseToRupeeString(order.amount),
    purpose: m.purpose ?? '',
    status: order.status === 'paid' ? 'Completed' : 'Pending',
    payments: payments.map((p) => `${base}/v2/payments/${paymentId(p)}/`),
    send_sms: m.send_sms === 'true',
    send_email: m.send_email === 'true',
    sms_status: m.send_sms === 'true' ? 'Pending' : null,
    email_status: m.send_email === 'true' ? 'Pending' : null,
    shorturl: null,
    longurl: `${base}/@sandpay/${order.receipt ?? ''}/`,
    redirect_url: m.redirect_url ?? '',
    webhook: m.webhook ?? '',
    scheduled_at: null,
    expires_at: m.expires_at ?? null,
    allow_repeated_payments: m.allow_repeated_payments === 'true',
    mark_fulfilled: true,
    customer_id: null,
    created_at: iso(order.createdAt),
    modified_at: iso(order.createdAt),
    resource_uri: `${base}/v2/payment_requests/${order.receipt ?? ''}/`,
  };
}

export function serializePayment(payment: Payment, order: Order, base: string) {
  const m = order.meta ?? {};
  const ok = payment.status === 'captured' || payment.status === 'authorized' || payment.status === 'refunded';
  return {
    id: paymentId(payment),
    title: m.purpose ?? '',
    payment_type: 'Payment Request',
    status: ok,
    currency: payment.currency,
    amount: paiseToRupeeString(payment.amount),
    name: m.buyer_name ?? '',
    email: m.email ?? '',
    phone: m.phone ?? '',
    instrument_type: INSTRUMENTS[payment.method],
    billing_instrument: payment.method === 'upi' ? (payment.vpa ?? '') : payment.bank ?? payment.wallet ?? payment.provider ?? payment.cardNetwork ?? '',
    failure: payment.status === 'failed' ? { reason: payment.error?.reason ?? 'payment_failed', message: payment.error?.description ?? 'Payment failed' } : null,
    completed_at: payment.status === 'created' ? null : iso(payment.authorizedAt ?? payment.createdAt),
    created_at: iso(payment.createdAt),
    tax_invoice_id: '',
    payment_request: `${base}/v2/payment_requests/${order.receipt ?? ''}/`,
    resource_uri: `${base}/v2/payments/${paymentId(payment)}/`,
  };
}

export function serializeRefund(refund: Refund, payment: Payment) {
  return {
    id: refundId(refund),
    payment_id: paymentId(payment),
    status: refund.status === 'processed' ? 'Refunded' : refund.status === 'failed' ? 'Failed' : 'Pending',
    type: typeof refund.notes.type === 'string' ? refund.notes.type : 'RFD',
    body: typeof refund.notes.body === 'string' ? refund.notes.body : '',
    refund_amount: paiseToRupeeString(refund.amount),
    total_amount: paiseToRupeeString(payment.amount),
    transaction_id: refund.receipt,
    created_at: iso(refund.createdAt),
  };
}
