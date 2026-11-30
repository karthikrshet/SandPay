// Engine entities → Airpay response fields and verify XML. TRANSACTIONSTATUS: 200 success,
// 211 processing, 400 failed, 401 dropped (approximate mapping).
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { escapeHtml, numericId, paiseToRupeeString } from '@sandpay/gateway-kit';
import { secureHash, type AirpayCredential } from './checksum.ts';

export const STATUS = { success: '200', processing: '211', failed: '400', dropped: '401' } as const;
const CHMOD: Record<PaymentMethod, string> = { upi: 'upi', card: 'pg', netbanking: 'nb', wallet: 'ppc', emi: 'emi', cardless_emi: 'emi', paylater: 'paylater', bank_transfer: 'nb', app: 'ppc' };

export const apTransactionId = (payment: Payment): string => numericId(payment.id, 9);
export const apRefundId = (refund: Refund): string => `RF${numericId(refund.id, 9)}`;

export function transactionStatus(payment: Payment | undefined): string {
  if (!payment || payment.status === 'created' || payment.status === 'authorized') return STATUS.processing;
  if (payment.captured) return STATUS.success;
  return payment.error?.reason === 'payment_cancelled' ? STATUS.dropped : STATUS.failed;
}

const MESSAGES: Record<string, string> = { [STATUS.success]: 'Success', [STATUS.processing]: 'Transaction in process', [STATUS.failed]: 'Failed', [STATUS.dropped]: 'Dropped' };

export function responseFields(order: Order, payment: Payment, c: AirpayCredential): Record<string, string> {
  const status = transactionStatus(payment);
  const base = { TRANSACTIONID: order.receipt ?? order.id, APTRANSACTIONID: apTransactionId(payment), AMOUNT: paiseToRupeeString(order.amount), TRANSACTIONSTATUS: status, MESSAGE: MESSAGES[status] ?? 'Failed' };
  return {
    ...base,
    CHMOD: CHMOD[payment.method],
    CUSTOMVAR: order.meta?.customvar ?? '',
    CURRENCYCODE: '356',
    ...(payment.method === 'upi' && payment.vpa && { CUSTOMERVPA: payment.vpa }),
    ap_SecureHash: secureHash(base, c),
  };
}

const tag = (name: string, value: string) => `<${name}>${escapeHtml(value)}</${name}>`;

export function verifyXml(order: Order | undefined, payment: Payment | undefined, refunds: readonly Refund[], c: AirpayCredential): string {
  if (!order) return '<?xml version="1.0" encoding="UTF-8"?><RESPONSE><TRANSACTION><TRANSACTIONSTATUS>404</TRANSACTIONSTATUS><MESSAGE>Transaction not found</MESSAGE></TRANSACTION></RESPONSE>';
  const status = transactionStatus(payment);
  const fields = payment ? responseFields(order, payment, c) : { TRANSACTIONID: order.receipt ?? '', APTRANSACTIONID: '', AMOUNT: paiseToRupeeString(order.amount), TRANSACTIONSTATUS: status, MESSAGE: 'Transaction initiated' };
  const refundXml = refunds.map((r) => `<REFUND>${tag('REFUNDID', apRefundId(r))}${tag('MERCHANTREFUNDID', r.receipt ?? '')}${tag('AMOUNT', paiseToRupeeString(r.amount))}${tag('STATUS', r.status === 'processed' ? 'Refunded' : r.status === 'failed' ? 'Failed' : 'Refund Initiated')}</REFUND>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><RESPONSE><TRANSACTION>${Object.entries(fields).map(([k, v]) => tag(k, v)).join('')}<REFUNDS>${refundXml}</REFUNDS></TRANSACTION></RESPONSE>`;
}
