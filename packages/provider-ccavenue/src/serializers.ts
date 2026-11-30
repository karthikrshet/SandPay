// Engine entities → CCAvenue's decrypted response fields and order-status JSON.
import type { Order, Payment, PaymentMethod } from '@sandpay/core';
import { numericId, paiseToRupeeString } from '@sandpay/gateway-kit';

export type CcavenueStatus = 'Success' | 'Failure' | 'Aborted' | 'Awaited';

export function statusOf(payment: Payment): CcavenueStatus {
  if (payment.status === 'created') return 'Awaited';
  if (payment.status === 'failed') return payment.error?.reason === 'payment_cancelled' ? 'Aborted' : 'Failure';
  return 'Success';
}

const MODES: Record<PaymentMethod, string> = { upi: 'Unified Payments', card: 'Credit Card', netbanking: 'Net Banking', wallet: 'Wallet', emi: 'EMI', cardless_emi: 'Cardless EMI', paylater: 'Pay Later', bank_transfer: 'NEFT/RTGS', app: 'Wallet' };

export const paymentMode = (payment: Payment): string => (payment.method === 'card' && payment.cardType === 'debit' ? 'Debit Card' : MODES[payment.method]);

const pad = (n: number) => String(n).padStart(2, '0');
/** "29/11/2026 23:59:01" in IST, CCAvenue's trans_date format. */
export function transDate(unixSeconds: number): string {
  const d = new Date((unixSeconds + 19_800) * 1000);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export const trackingId = (payment: Payment): string => numericId(payment.id, 12);

/** The merchant's own request fields, kept in order meta. */
export const requestField = (order: Order, name: string): string => order.meta?.[name] ?? '';

/** Fields encrypted into encResp for the redirect and the S2S notification. */
export function responseFields(order: Order, payment: Payment): Record<string, string> {
  const status = statusOf(payment);
  return {
    order_id: order.receipt ?? '',
    tracking_id: trackingId(payment),
    bank_ref_no: status === 'Success' ? numericId(`b_${payment.id}`, 12) : 'null',
    order_status: status,
    failure_message: status === 'Failure' ? (payment.error?.description ?? '') : '',
    payment_mode: paymentMode(payment),
    card_name: payment.method === 'card' || payment.method === 'emi' ? (payment.cardNetwork ?? 'Visa') : payment.method === 'netbanking' ? (payment.bank ?? '') : payment.method === 'upi' ? 'UPI' : (payment.wallet ?? payment.provider ?? ''),
    status_code: status === 'Success' ? '0' : 'null',
    status_message: status === 'Success' ? 'Y' : status === 'Aborted' ? 'Transaction cancelled by the customer' : (payment.error?.description ?? 'Transaction pending'),
    currency: order.currency,
    amount: paiseToRupeeString(order.amount),
    billing_name: requestField(order, 'billing_name'),
    billing_email: requestField(order, 'billing_email'),
    billing_tel: requestField(order, 'billing_tel'),
    merchant_param1: requestField(order, 'merchant_param1'),
    merchant_param2: requestField(order, 'merchant_param2'),
    merchant_param3: requestField(order, 'merchant_param3'),
    merchant_param4: requestField(order, 'merchant_param4'),
    merchant_param5: requestField(order, 'merchant_param5'),
    vault: 'N',
    offer_type: 'null',
    offer_code: 'null',
    discount_value: '0.0',
    mer_amount: paiseToRupeeString(order.amount),
    eci_value: 'null',
    retry: 'N',
    response_code: status === 'Success' ? '0' : '',
    billing_notes: '',
    trans_date: transDate(payment.createdAt),
    bin_country: 'INDIA',
  };
}

/** order_status in the orderStatusTracker API, which uses a longer vocabulary. */
export function trackerStatus(payment: Payment | undefined): string {
  if (!payment) return 'Initiated';
  if (payment.status === 'refunded') return 'Refunded';
  if (payment.captured && payment.amountRefunded > 0) return 'Shipped';
  return { Success: 'Successful', Failure: 'Unsuccessful', Aborted: 'Aborted', Awaited: 'Awaited' }[statusOf(payment)];
}

export function orderStatusBody(order: Order, payment: Payment | undefined) {
  return {
    error_desc: '',
    order_no: order.receipt,
    reference_no: payment ? trackingId(payment) : '',
    order_status: trackerStatus(payment),
    order_amt: order.amount / 100,
    order_currncy: order.currency,
    order_date_time: transDate(order.createdAt).replace(/\//g, '-'),
    order_bank_ref_no: payment && statusOf(payment) === 'Success' ? numericId(`b_${payment.id}`, 12) : '',
    order_bank_response: payment ? (statusOf(payment) === 'Success' ? 'SUCCESS' : (payment.error?.description ?? 'PENDING')) : '',
    order_card_name: payment ? paymentMode(payment) : '',
    order_gross_amt: order.amount / 100,
    order_fee_flat: 0,
    order_tax: 0,
    order_TDS: 0,
    refund_amt: payment ? payment.amountRefunded / 100 : 0,
    status: 0,
    error_code: '',
  };
}
