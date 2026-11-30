// Engine entities → PayPal Orders v2 and Payments v2 objects.
// SandPay settles the buyer's payment when they approve; the capture call then reveals the
// result: COMPLETED or PENDING captures, or 422 INSTRUMENT_DECLINED when the buyer's funding
// failed (the buyer then approves again). Order status: CREATED / PAYER_ACTION_REQUIRED →
// APPROVED (buyer done) → COMPLETED (after capture).
import type { Order, Payment, Refund } from '@sandpay/core';
import { paiseToRupeeString } from '@sandpay/gateway-kit';
import { captureId, payerId, paypalOrderId, refundId } from './ids.ts';

const iso = (s: number) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const money = (amount: number, currency: string) => ({ currency_code: currency, value: paiseToRupeeString(amount) });

export type CaptureStatus = 'COMPLETED' | 'PENDING' | 'DECLINED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
export function captureStatus(payment: Payment): CaptureStatus {
  if (payment.captured) return payment.amountRefunded === 0 ? 'COMPLETED' : payment.amountRefunded >= payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  return payment.status === 'failed' ? 'DECLINED' : 'PENDING';
}

export function orderStatus(order: Order, payments: readonly Payment[]): string {
  if (order.meta?.voided) return 'VOIDED';
  const latest = payments.find((p) => p.captured) ?? payments[0];
  const awaitingBuyer = order.meta?.experience === 'payment_source' ? 'PAYER_ACTION_REQUIRED' : 'CREATED';
  if (!latest || latest.error?.reason === 'payment_cancelled') return awaitingBuyer;
  if (latest.status === 'failed') {
    // A declined funding source is reported by the capture call (422 INSTRUMENT_DECLINED);
    // after that the buyer has to approve again.
    const failed = payments.filter((p) => p.status === 'failed' && p.error?.reason !== 'payment_cancelled').length;
    return Number(order.meta?.declines ?? 0) >= failed ? awaitingBuyer : 'APPROVED';
  }
  return order.meta?.capture_requested === latest.id ? 'COMPLETED' : 'APPROVED';
}

export function serializeCapture(order: Order, payment: Payment, base: string) {
  const status = captureStatus(payment);
  const id = captureId(payment);
  return {
    id,
    status,
    ...(status === 'PENDING' && { status_details: { reason: 'PENDING_REVIEW' } }),
    ...(status === 'DECLINED' && { status_details: { reason: 'DECLINED_BY_RISK_FRAUD_FILTERS' }, processor_response: { response_code: '5120', avs_code: 'G', cvv_code: 'P' } }),
    amount: money(payment.amount, order.currency),
    final_capture: true,
    seller_protection: { status: 'ELIGIBLE', dispute_categories: ['ITEM_NOT_RECEIVED', 'UNAUTHORIZED_TRANSACTION'] },
    ...(payment.captured && { seller_receivable_breakdown: { gross_amount: money(payment.amount, order.currency), paypal_fee: money(payment.fee ?? 0, order.currency), net_amount: money(payment.amount - (payment.fee ?? 0), order.currency) } }),
    ...(order.meta?.custom_id && { custom_id: order.meta.custom_id }),
    ...(order.meta?.invoice_id && { invoice_id: order.meta.invoice_id }),
    links: [
      { href: `${base}/v2/payments/captures/${id}`, rel: 'self', method: 'GET' },
      { href: `${base}/v2/payments/captures/${id}/refund`, rel: 'refund', method: 'POST' },
      { href: `${base}/v2/checkout/orders/${paypalOrderId(order)}`, rel: 'up', method: 'GET' },
    ],
    create_time: iso(payment.createdAt),
    update_time: iso(payment.capturedAt ?? payment.createdAt),
  };
}

export function serializeOrder(order: Order, payments: readonly Payment[], base: string, approveUrl: string) {
  const status = orderStatus(order, payments);
  const id = paypalOrderId(order);
  const shown = payments.find((p) => p.captured) ?? payments[0];
  const actionRel = order.meta?.experience === 'payment_source' ? 'payer-action' : 'approve';
  return {
    id,
    intent: 'CAPTURE',
    status,
    ...(order.meta?.experience === 'payment_source' && { payment_source: { paypal: {} } }),
    purchase_units: [
      {
        reference_id: order.receipt ?? 'default',
        amount: money(order.amount, order.currency),
        ...(order.meta?.custom_id && { custom_id: order.meta.custom_id }),
        ...(order.meta?.invoice_id && { invoice_id: order.meta.invoice_id }),
        ...(status === 'COMPLETED' && shown && { payments: { captures: [serializeCapture(order, shown, base)] } }),
      },
    ],
    ...(status === 'APPROVED' || status === 'COMPLETED' ? { payer: { payer_id: payerId(order), email_address: order.meta?.email ?? 'sb-buyer@personal.example.com', name: { given_name: 'Sandbox', surname: 'Buyer' } } } : {}),
    create_time: iso(order.createdAt),
    links: [
      { href: `${base}/v2/checkout/orders/${id}`, rel: 'self', method: 'GET' },
      ...(status === 'CREATED' || status === 'PAYER_ACTION_REQUIRED' ? [{ href: approveUrl, rel: actionRel, method: 'GET' }] : []),
      ...(status !== 'COMPLETED' && status !== 'VOIDED' ? [{ href: `${base}/v2/checkout/orders/${id}`, rel: 'update', method: 'PATCH' }, { href: `${base}/v2/checkout/orders/${id}/capture`, rel: 'capture', method: 'POST' }] : []),
    ],
  };
}

export function serializeRefund(refund: Refund, order: Order, payment: Payment, base: string) {
  const id = refundId(refund);
  return {
    id,
    status: refund.status === 'processed' ? 'COMPLETED' : refund.status === 'failed' ? 'FAILED' : 'PENDING',
    ...(refund.status === 'pending' && { status_details: { reason: 'ECHECK' } }),
    amount: money(refund.amount, order.currency),
    ...(refund.receipt && { invoice_id: refund.receipt }),
    ...(refund.notes?.note_to_payer && { note_to_payer: refund.notes.note_to_payer }),
    links: [
      { href: `${base}/v2/payments/refunds/${id}`, rel: 'self', method: 'GET' },
      { href: `${base}/v2/payments/captures/${captureId(payment)}`, rel: 'up', method: 'GET' },
    ],
    create_time: iso(refund.createdAt),
    update_time: iso(refund.processedAt ?? refund.createdAt),
  };
}
