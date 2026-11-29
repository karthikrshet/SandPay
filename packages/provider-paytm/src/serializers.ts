// Engine entities → Paytm callback params, order status and refund bodies.
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { istDateTime, numericId, paiseToRupeeString } from '@sandpay/gateway-kit';

export type TxnStatus = 'TXN_SUCCESS' | 'TXN_FAILURE' | 'PENDING';

export function txnStatus(payment: Payment): TxnStatus {
  return payment.status === 'created' ? 'PENDING' : payment.status === 'failed' ? 'TXN_FAILURE' : 'TXN_SUCCESS';
}

const RESULT: Record<TxnStatus, [string, string]> = {
  TXN_SUCCESS: ['01', 'Txn Success'],
  PENDING: ['400', 'Transaction status not confirmed yet.'],
  TXN_FAILURE: ['227', 'Your payment has been declined by your bank.'],
};

export function resultOf(payment: Payment): [string, string] {
  if (payment.status === 'failed' && payment.error?.reason === 'payment_cancelled') return ['141', 'User has not completed transaction.'];
  if (payment.status === 'failed' && payment.error?.reason === 'insufficient_funds') return ['235', 'Wallet balance Insufficient'];
  return RESULT[txnStatus(payment)];
}

export function paymentMode(payment: Payment): string {
  const modes: Record<PaymentMethod, string> = { upi: 'UPI', card: payment.cardType === 'debit' ? 'DC' : 'CC', netbanking: 'NB', wallet: 'PPI', emi: 'EMI', cardless_emi: 'EMI', paylater: 'PAYTM_DIGITAL_CREDIT', bank_transfer: 'NB', app: 'PPI' };
  return modes[payment.method];
}

const gatewayName = (payment: Payment): string => (payment.method === 'netbanking' ? (payment.bank ?? 'HDFC') : payment.method === 'wallet' ? 'WALLET' : payment.method === 'upi' ? 'PPBL' : 'HDFC');

export const txnId = (payment: Payment): string => numericId(payment.id, 20);
const bankTxnId = (payment: Payment): string => (txnStatus(payment) === 'TXN_SUCCESS' ? numericId(`b_${payment.id}`, 12) : '');

/** Params posted to callbackUrl (and in the S2S notification), before CHECKSUMHASH is added. */
export interface CallbackParams extends Record<string, string> {
  STATUS: TxnStatus;
}

export function callbackParams(order: Order, payment: Payment, mid: string): CallbackParams {
  const [code, message] = resultOf(payment);
  return {
    BANKNAME: payment.method === 'netbanking' ? (payment.bank ?? '') : '',
    BANKTXNID: bankTxnId(payment),
    CURRENCY: 'INR',
    GATEWAYNAME: gatewayName(payment),
    MID: mid,
    ORDERID: order.receipt ?? '',
    PAYMENTMODE: paymentMode(payment),
    RESPCODE: code,
    RESPMSG: message,
    STATUS: txnStatus(payment),
    TXNAMOUNT: paiseToRupeeString(payment.amount),
    TXNDATE: `${istDateTime(payment.createdAt)}.0`,
    TXNID: txnId(payment),
  };
}

/** body of POST /v3/order/status */
export function statusBody(order: Order, payment: Payment | undefined, mid: string) {
  if (!payment) {
    return { resultInfo: { resultStatus: 'PENDING', resultCode: '402', resultMsg: 'Looks like the payment is not complete. Please wait while we confirm the status with your bank.' }, orderId: order.receipt, mid, txnAmount: paiseToRupeeString(order.amount) };
  }
  const [code, message] = resultOf(payment);
  return {
    resultInfo: { resultStatus: txnStatus(payment), resultCode: code, resultMsg: message },
    txnId: txnId(payment),
    bankTxnId: bankTxnId(payment),
    orderId: order.receipt,
    txnAmount: paiseToRupeeString(payment.amount),
    txnType: 'SALE',
    gatewayName: gatewayName(payment),
    bankName: payment.method === 'netbanking' ? (payment.bank ?? '') : '',
    mid,
    paymentMode: paymentMode(payment),
    refundAmt: paiseToRupeeString(payment.amountRefunded),
    txnDate: `${istDateTime(payment.createdAt)}.0`,
  };
}

export const refundId = (refund: Refund): string => numericId(refund.id, 20);

export function refundStatusBody(refund: Refund, order: Order, payment: Payment, mid: string) {
  const status = refund.status === 'processed' ? 'TXN_SUCCESS' : refund.status === 'failed' ? 'TXN_FAILURE' : 'PENDING';
  const [code, message] = status === 'TXN_SUCCESS' ? ['10', 'Refund Successfull'] : status === 'PENDING' ? ['601', 'Refund request was raised for this transaction. But it is pending state.'] : ['629', 'Refund failed'];
  return {
    orderId: order.receipt,
    userCreditInitiateStatus: status === 'TXN_SUCCESS' ? 'SUCCESS' : status === 'PENDING' ? 'PENDING' : 'FAILED',
    mid,
    merchantRefundRequestTimestamp: `${istDateTime(refund.createdAt)}.0`,
    resultInfo: { resultStatus: status, resultCode: code, resultMsg: message },
    txnTimestamp: `${istDateTime(payment.createdAt)}.0`,
    acceptRefundTimestamp: `${istDateTime(refund.createdAt)}.0`,
    acceptRefundStatus: 'SUCCESS',
    refundDetailInfoList: [{ refundType: 'TO_SOURCE', payMethod: paymentMode(payment), userCreditExpectedDate: istDateTime(refund.processAt).slice(0, 10), refundAmount: paiseToRupeeString(refund.amount) }],
    userCreditInitiateTimestamp: `${istDateTime(refund.processedAt ?? refund.createdAt)}.0`,
    totalRefundAmount: paiseToRupeeString(refund.amount),
    refId: refund.receipt,
    txnAmount: paiseToRupeeString(payment.amount),
    refundId: refundId(refund),
    txnId: txnId(payment),
    refundAmount: paiseToRupeeString(refund.amount),
  };
}
