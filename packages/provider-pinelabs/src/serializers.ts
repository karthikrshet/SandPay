// Engine entities → Plural order and refund bodies (amounts in paise objects).
import type { Order, Payment, PaymentMethod, Refund } from '@sandpay/core';
import { numericId } from '@sandpay/gateway-kit';

export const pluralOrderId = (order: Order): string => `v1-${numericId(order.id, 10)}-aa-${order.id.slice(-6)}`;
export const pluralRefundId = (refund: Refund): string => `v1-${numericId(refund.id, 10)}-rf-${refund.id.slice(-6)}`;

export type PluralStatus = 'CREATED' | 'PENDING' | 'PROCESSED' | 'AUTHORIZED' | 'FAILED' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';

export function orderStatus(order: Order, payments: readonly Payment[]): PluralStatus {
  const paid = payments.find((p) => p.captured);
  if (paid) return paid.amountRefunded === 0 ? 'PROCESSED' : paid.amountRefunded >= paid.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  if (order.meta?.cancelled) return 'CANCELLED';
  const latest = payments[0];
  if (!latest) return 'CREATED';
  if (latest.status === 'created') return 'PENDING';
  if (latest.status === 'authorized') return 'AUTHORIZED';
  return 'FAILED';
}

const METHODS: Record<PaymentMethod, string> = { upi: 'UPI', card: 'CARD', netbanking: 'NETBANKING', wallet: 'WALLET', emi: 'CREDIT_EMI', cardless_emi: 'CARDLESS_EMI', paylater: 'BNPL', bank_transfer: 'NETBANKING', app: 'WALLET' };
const iso = (s: number) => new Date(s * 1000).toISOString();

export function paymentStatus(payment: Payment): string {
  return payment.status === 'created' ? 'PENDING' : payment.status === 'failed' ? 'FAILED' : payment.status === 'authorized' ? 'AUTHORIZED' : 'PROCESSED';
}

export function serializeOrder(order: Order, payments: readonly Payment[], merchantId: string) {
  return {
    order_id: pluralOrderId(order),
    merchant_order_reference: order.receipt,
    type: 'CHARGE',
    status: orderStatus(order, payments),
    merchant_id: merchantId,
    order_amount: { value: order.amount, currency: order.currency },
    pre_auth: false,
    callback_url: order.meta?.callback_url ?? null,
    payments: payments.map((p) => ({
      id: `${pluralOrderId(order)}-${p.id.slice(-6)}`,
      merchant_payment_reference: p.id,
      status: paymentStatus(p),
      payment_amount: { value: p.amount, currency: p.currency },
      payment_method: METHODS[p.method],
      payment_option: p.method === 'upi' ? { upi_details: { txn_mode: p.upiFlow === 'collect' ? 'COLLECT' : 'INTENT', payer: { vpa: p.vpa } } } : null,
      acquirer_data: p.captured ? { approval_code: numericId(`a_${p.id}`, 6), acquirer_reference: numericId(`r_${p.id}`, 12), rrn: numericId(`n_${p.id}`, 12) } : null,
      error_detail: p.status === 'failed' ? { code: (p.error?.reason ?? 'PAYMENT_FAILED').toUpperCase(), message: p.error?.description ?? 'Payment failed' } : null,
      created_at: iso(p.createdAt),
      updated_at: iso(p.authorizedAt ?? p.createdAt),
    })),
    created_at: iso(order.createdAt),
    updated_at: iso(payments[0]?.createdAt ?? order.createdAt),
  };
}

export function serializeRefund(refund: Refund, order: Order, merchantId: string) {
  return {
    order_id: pluralRefundId(refund),
    parent_order_id: pluralOrderId(order),
    merchant_order_reference: refund.receipt,
    type: 'REFUND',
    status: refund.status === 'processed' ? 'PROCESSED' : refund.status === 'failed' ? 'FAILED' : 'PENDING',
    merchant_id: merchantId,
    order_amount: { value: refund.amount, currency: refund.currency },
    created_at: iso(refund.createdAt),
    updated_at: iso(refund.processedAt ?? refund.createdAt),
  };
}
