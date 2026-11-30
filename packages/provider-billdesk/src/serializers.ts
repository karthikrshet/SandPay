// Engine entities → BillDesk v1.2 order, transaction and refund objects. Amounts are rupee
// strings; currency is the ISO numeric code. auth_status: 0300 success, 0399 failure,
// 0002 pending. refund_status: 0799 success, 0699 cancelled, 0899 failed (SandPay uses
// "0700" for an accepted refund still in progress — approximate).
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { numericId, paiseToRupeeString } from '@sandpay/gateway-kit';

export const CURRENCY_INR = '356';
export const AUTH_STATUS = { success: '0300', failure: '0399', pending: '0002' } as const;
export const REFUND_STATUS = { success: '0799', accepted: '0700', failed: '0899' } as const;

const METHODS: Record<PaymentMethod, string> = { upi: 'upi', card: 'card', netbanking: 'netbanking', wallet: 'wallet', emi: 'emi', cardless_emi: 'emi', paylater: 'paylater', bank_transfer: 'netbanking', app: 'wallet' };
const iso = (s: number) => new Date(s * 1000).toISOString().replace('Z', '+00:00');

export const bdOrderId = (order: Order): string => `BD${numericId(order.id, 10)}${order.id.slice(-4).toUpperCase()}`;
export const transactionId = (payment: Payment): string => `X${numericId(payment.id, 11)}`;
export const refundId = (refund: Refund): string => `RF${numericId(refund.id, 12)}`;

export function authStatus(payment: Payment): string {
  if (payment.captured) return AUTH_STATUS.success;
  if (payment.status === 'created' || payment.status === 'authorized') return AUTH_STATUS.pending;
  return AUTH_STATUS.failure;
}

export function serializeOrder(order: Order, mercid: string, links: { href: string; rdata: string }) {
  return {
    objectid: 'order',
    orderid: order.receipt,
    bdorderid: bdOrderId(order),
    mercid,
    order_date: iso(order.createdAt),
    amount: paiseToRupeeString(order.amount),
    currency: CURRENCY_INR,
    ru: order.meta?.ru ?? null,
    itemcode: 'DIRECT',
    status: order.status === 'paid' ? 'COMPLETED' : 'ACTIVE',
    createdon: iso(order.createdAt),
    links: [
      { href: links.href, rel: 'redirect', method: 'POST', parameters: { mercid, bdorderid: bdOrderId(order), rdata: links.rdata }, valid_date: iso(order.createdAt + 30 * 60) },
    ],
  };
}

export function serializeTransaction(order: Order, payment: Payment, mercid: string) {
  const status = authStatus(payment);
  return {
    objectid: 'transaction',
    transactionid: transactionId(payment),
    orderid: order.receipt,
    mercid,
    transaction_date: iso(payment.createdAt),
    amount: paiseToRupeeString(payment.amount),
    surcharge: '0.00',
    discount: '0.00',
    charge_amount: paiseToRupeeString(payment.amount),
    currency: CURRENCY_INR,
    payment_method_type: METHODS[payment.method],
    bankid: payment.bank ?? (payment.method === 'upi' ? 'UPI' : 'HDF'),
    bank_ref_no: payment.captured ? numericId(`b_${payment.id}`, 12) : null,
    auth_status: status,
    transaction_error_code: status === AUTH_STATUS.success ? 'TRS0000' : status === AUTH_STATUS.pending ? 'TRPPE0002' : 'TRPPE0035',
    transaction_error_desc: status === AUTH_STATUS.success ? 'Transaction Successful' : status === AUTH_STATUS.pending ? 'Transaction Pending' : (payment.error?.description ?? 'Transaction Failed'),
    transaction_error_type: status === AUTH_STATUS.success ? 'success' : status === AUTH_STATUS.pending ? 'pending' : 'payment_processing_error',
    refund_info: [],
  };
}

export function serializeRefund(refund: Refund, order: Order, payment: Payment, mercid: string) {
  return {
    objectid: 'refund',
    refundid: refundId(refund),
    transactionid: transactionId(payment),
    orderid: order.receipt,
    mercid,
    merc_refund_ref_no: refund.receipt,
    refund_date: iso(refund.createdAt),
    txn_amount: paiseToRupeeString(payment.amount),
    refund_amount: paiseToRupeeString(refund.amount),
    currency: CURRENCY_INR,
    refund_status: refund.status === 'processed' ? REFUND_STATUS.success : refund.status === 'failed' ? REFUND_STATUS.failed : REFUND_STATUS.accepted,
  };
}
