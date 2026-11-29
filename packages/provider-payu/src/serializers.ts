// Engine payments → the field sets PayU posts to surl/furl and returns from verify_payment.
import type { Order, Payment, PaymentMethod } from '@sandpay/core';
import { istDateTime, numericId, paiseToRupeeString } from '@sandpay/gateway-kit';
import { responseHash } from './hash.ts';

export type PayuStatus = 'success' | 'failure' | 'pending';

export const statusOf = (payment: Payment): PayuStatus => (payment.status === 'created' ? 'pending' : payment.status === 'failed' ? 'failure' : 'success');

export function unmappedStatus(payment: Payment): string {
  if (payment.status === 'created') return 'pending';
  if (payment.status === 'failed') return payment.error?.reason === 'payment_cancelled' ? 'userCancelled' : 'failed';
  if (payment.status === 'authorized') return 'auth';
  return 'captured';
}

export function modeOf(payment: Payment): string {
  const modes: Record<PaymentMethod, string> = { upi: 'UPI', card: payment.cardType === 'debit' ? 'DC' : 'CC', netbanking: 'NB', wallet: 'CASH', emi: 'EMI', cardless_emi: 'EMI', paylater: 'BNPL', bank_transfer: 'NEFT', app: 'CASH' };
  return modes[payment.method];
}

const BANKCODES: Partial<Record<PaymentMethod, (p: Payment) => string>> = {
  upi: () => 'UPI',
  card: (p) => (p.cardType === 'debit' ? 'DC' : 'CC'),
  netbanking: (p) => `${(p.bank ?? 'HDFC').slice(0, 3)}B`,
  wallet: (p) => (p.wallet ?? 'PAYTM').toUpperCase(),
  emi: (p) => `EMI${p.emiMonths ?? 3}`,
  cardless_emi: (p) => (p.provider ?? 'ZESTMON').toUpperCase(),
  paylater: (p) => (p.provider ?? 'LAZYPAY').toUpperCase(),
  app: (p) => (p.provider ?? 'CRED').toUpperCase(),
};

const ERRORS: Record<string, [string, string]> = {
  insufficient_funds: ['E308', 'Insufficient Balance'],
  bank_technical_error: ['E500', 'Bank was unable to authenticate'],
  incorrect_pin: ['E1605', 'Incorrect UPI PIN'],
  payment_cancelled: ['E1605', 'Transaction cancelled by user'],
};

/** The merchant's own request fields, kept in order meta. */
export interface PayuRequest {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  udf1: string;
  udf2: string;
  udf3: string;
  udf4: string;
  udf5: string;
  surl: string;
  furl: string;
}

export function requestOf(order: Order): PayuRequest {
  const m = order.meta ?? {};
  const f = (k: string) => m[k] ?? '';
  return { key: f('key'), txnid: order.receipt ?? '', amount: f('amount') || paiseToRupeeString(order.amount), productinfo: f('productinfo'), firstname: f('firstname'), email: f('email'), phone: f('phone'), udf1: f('udf1'), udf2: f('udf2'), udf3: f('udf3'), udf4: f('udf4'), udf5: f('udf5'), surl: f('surl'), furl: f('furl') };
}

/** Fields posted to surl/furl (and in webhooks), hash included. */
export function responseFields(order: Order, payment: Payment, salt: string): Record<string, string> {
  const request = requestOf(order);
  const status = statusOf(payment);
  const [error, errorMessage] = status === 'failure' ? (ERRORS[payment.error?.reason ?? ''] ?? ['E000', payment.error?.description ?? 'Transaction failed']) : ['E000', 'No Error'];
  const card = payment.method === 'card' || payment.method === 'emi';
  return {
    mihpayid: numericId(payment.id, 11),
    mode: modeOf(payment),
    status,
    unmappedstatus: unmappedStatus(payment),
    key: request.key,
    txnid: request.txnid,
    amount: request.amount,
    discount: '0.00',
    net_amount_debit: status === 'success' ? paiseToRupeeString(payment.amount) : '0',
    addedon: istDateTime(payment.createdAt),
    productinfo: request.productinfo,
    firstname: request.firstname,
    lastname: '',
    email: request.email,
    phone: request.phone,
    udf1: request.udf1,
    udf2: request.udf2,
    udf3: request.udf3,
    udf4: request.udf4,
    udf5: request.udf5,
    field9: errorMessage,
    payment_source: 'payu',
    PG_TYPE: payment.method === 'upi' ? 'UPI-PG' : card ? 'CC-PG' : `${modeOf(payment)}-PG`,
    bank_ref_num: status === 'success' ? numericId(`r_${payment.id}`, 12) : '',
    bankcode: BANKCODES[payment.method]?.(payment) ?? modeOf(payment),
    error,
    error_Message: errorMessage,
    cardnum: card ? 'XXXXXXXXXXXX1111' : '',
    issuing_bank: card ? 'HDFC' : '',
    card_type: card ? (payment.cardNetwork ?? 'VISA').toUpperCase() : '',
    hash: responseHash({ ...request, status }, salt),
  };
}

/** One entry of verify_payment's transaction_details. */
export function verifyEntry(order: Order, payment: Payment) {
  const fields = responseFields(order, payment, '');
  return {
    mihpayid: fields.mihpayid,
    request_id: '',
    bank_ref_num: fields.bank_ref_num || null,
    amt: fields.amount,
    transaction_amount: fields.amount,
    txnid: fields.txnid,
    additional_charges: '0.00',
    productinfo: fields.productinfo,
    firstname: fields.firstname,
    bankcode: fields.bankcode,
    udf1: fields.udf1,
    udf2: fields.udf2,
    udf3: fields.udf3,
    udf4: fields.udf4,
    udf5: fields.udf5,
    field9: fields.field9,
    error_code: fields.error,
    addedon: fields.addedon,
    payment_source: 'payu',
    card_type: fields.card_type || null,
    error_Message: fields.error_Message,
    net_amount_debit: Number(fields.net_amount_debit),
    disc: '0.00',
    mode: fields.mode,
    PG_TYPE: fields.PG_TYPE,
    card_no: fields.cardnum || null,
    name_on_card: null,
    status: fields.status,
    unmappedstatus: fields.unmappedstatus,
    Merchant_UTR: null,
    Settled_At: '0000-00-00 00:00:00',
  };
}
