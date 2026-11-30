// Engine entities → Zaakpay response fields and checkTxn order details. Response codes
// follow Zaakpay's published list where known; the rest are SandPay approximations.
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { istDateTime, numericId } from '@sandpay/gateway-kit';
import { fieldsChecksum } from './checksum.ts';

export const RESPONSE = {
  success: { code: '100', description: 'The transaction was completed successfully.' },
  failed: { code: '102', description: 'Transaction failed at the bank.' },
  cancelled: { code: '103', description: 'Transaction cancelled by the user.' },
  pending: { code: '206', description: 'Transaction is pending at the bank.' },
  initiated: { code: '190', description: 'Transaction initiated, awaiting payment.' },
  refundInitiated: { code: '230', description: 'Refund initiated successfully.' },
} as const;

const MODES: Record<PaymentMethod, string> = { upi: 'UPI', card: 'CC', netbanking: 'NB', wallet: 'WL', emi: 'EMI', cardless_emi: 'EMI', paylater: 'PL', bank_transfer: 'NB', app: 'WL' };

export const pgTransId = (payment: Payment): string => `ZP${numericId(payment.id, 14)}`;

export type ZaakpayTxnStatus = 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING' | 'INITIATED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';

export function txnStatus(payment: Payment | undefined): ZaakpayTxnStatus {
  if (!payment) return 'INITIATED';
  if (payment.captured) return payment.amountRefunded === 0 ? 'SUCCESS' : payment.amountRefunded >= payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  if (payment.status === 'created' || payment.status === 'authorized') return 'PENDING';
  return payment.error?.reason === 'payment_cancelled' ? 'CANCELLED' : 'FAILED';
}

export function responseOf(status: ZaakpayTxnStatus) {
  switch (status) {
    case 'SUCCESS':
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED':
      return RESPONSE.success;
    case 'PENDING':
      return RESPONSE.pending;
    case 'INITIATED':
      return RESPONSE.initiated;
    case 'CANCELLED':
      return RESPONSE.cancelled;
    default:
      return RESPONSE.failed;
  }
}

/** The fields posted back to returnUrl (and pushed as notifications), with checksum. */
export function responseFields(order: Order, payment: Payment, merchantIdentifier: string, secret: string): Record<string, string> {
  const response = responseOf(txnStatus(payment));
  const fields: Record<string, string> = {
    merchantIdentifier,
    orderId: order.receipt ?? order.id,
    amount: String(order.amount),
    responseCode: response.code,
    responseDescription: response.description,
    paymentMode: MODES[payment.method],
    pgTransId: pgTransId(payment),
    pgTransTime: istDateTime(payment.createdAt),
    ...(payment.bank && { bankid: payment.bank }),
    ...(order.meta?.productDescription && { productDescription: order.meta.productDescription }),
  };
  return { ...fields, checksum: fieldsChecksum(fields, secret) };
}

export const refundStatus = (refund: Refund): string => (refund.status === 'processed' ? 'SUCCESS' : refund.status === 'failed' ? 'FAILED' : 'PENDING');

export function orderDetail(order: Order, payment: Payment | undefined, refunds: readonly Refund[]) {
  const status = txnStatus(payment);
  const response = responseOf(status);
  return {
    orderDetail: { orderId: order.receipt ?? order.id, amount: String(order.amount), currency: order.currency, ...(payment && { txnId: pgTransId(payment), txnDate: istDateTime(payment.createdAt), paymentMode: MODES[payment.method] }) },
    txnStatus: status,
    responseCode: response.code,
    responseDescription: response.description,
    refundDetails: refunds.map((r) => ({ merchantRefId: r.receipt, amount: String(r.amount), status: refundStatus(r), refundDate: istDateTime(r.createdAt) })),
  };
}
