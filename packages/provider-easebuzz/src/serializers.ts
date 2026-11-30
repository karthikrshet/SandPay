// Engine payments → Easebuzz's return/webhook fields and transaction API entries.
import type { Order, Payment, PaymentMethod } from '@sandpay/core';
import { istDateTime, numericId, paiseToRupeeString } from '@sandpay/gateway-kit';
import { responseHash, UDFS } from './hash.ts';

export type EasebuzzFields = Record<string, string>;

export type EasebuzzStatus = 'success' | 'failure' | 'userCancelled' | 'pending';

export function statusOf(payment: Payment): EasebuzzStatus {
  if (payment.status === 'created') return 'pending';
  if (payment.status === 'failed') return payment.error?.reason === 'payment_cancelled' ? 'userCancelled' : 'failure';
  return 'success';
}

export function modeOf(payment: Payment): string {
  const modes: Record<PaymentMethod, string> = { upi: 'UPI', card: payment.cardType === 'debit' ? 'DC' : 'CC', netbanking: 'NB', wallet: 'MW', emi: 'EMI', cardless_emi: 'CLEMI', paylater: 'PL', bank_transfer: 'NEFT', app: 'MW' };
  return modes[payment.method];
}

export const easepayId = (payment: Payment): string => `E${numericId(payment.id, 12)}`;

export function requestOf(order: Order): EasebuzzFields {
  const m = order.meta ?? {};
  return { key: m.key ?? '', txnid: order.receipt ?? '', amount: m.amount ?? paiseToRupeeString(order.amount), productinfo: m.productinfo ?? '', firstname: m.firstname ?? '', email: m.email ?? '', phone: m.phone ?? '', surl: m.surl ?? '', furl: m.furl ?? '', ...Object.fromEntries(UDFS.map((u) => [u, m[u] ?? ''])) };
}

const ERRORS: Record<string, string> = { insufficient_funds: 'Insufficient funds', incorrect_pin: 'Incorrect UPI PIN', bank_technical_error: 'Bank server down', payment_cancelled: 'Transaction cancelled by user' };

export function responseFields(order: Order, payment: Payment, salt: string): EasebuzzFields {
  const request = requestOf(order);
  const status = statusOf(payment);
  const card = payment.method === 'card' || payment.method === 'emi';
  return {
    ...request,
    status,
    mode: modeOf(payment),
    unmappedstatus: status === 'success' ? 'captured' : status === 'pending' ? 'pending' : 'failed',
    cardCategory: card ? (payment.cardType === 'debit' ? 'DebitCard' : 'CreditCard') : 'NA',
    addedon: istDateTime(payment.createdAt),
    payment_source: 'Easebuzz',
    PG_TYPE: `${modeOf(payment)}-PG`,
    bank_ref_num: status === 'success' ? numericId(`b_${payment.id}`, 12) : '',
    bankcode: payment.bank ?? payment.wallet ?? payment.provider ?? modeOf(payment),
    error: status === 'success' ? 'NA' : (ERRORS[payment.error?.reason ?? ''] ?? 'Transaction pending'),
    error_Message: status === 'success' ? 'Successful Transaction' : (payment.error?.description ?? 'Transaction pending'),
    name_on_card: card ? (request.firstname ?? '') : 'NA',
    upi_va: payment.vpa ?? 'NA',
    cardnum: card ? '411111XXXXXX1111' : 'NA',
    issuing_bank: card ? 'HDFC Bank' : 'NA',
    easepayid: easepayId(payment),
    net_amount_debit: status === 'success' ? paiseToRupeeString(payment.amount) : '0',
    cash_back_percentage: '0',
    deduction_percentage: '0',
    hash: responseHash({ ...request, key: request.key ?? '', txnid: request.txnid ?? '', amount: request.amount ?? '', productinfo: request.productinfo ?? '', firstname: request.firstname ?? '', email: request.email ?? '', status }, salt),
  };
}
