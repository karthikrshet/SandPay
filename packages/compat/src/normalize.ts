// One payment model across gateways. Each gateway names states differently; your app
// should map them to something like this, and the compat suite checks SandPay's
// gateways all land on the same answer for the same customer behaviour.

export type NormalState = 'created' | 'pending' | 'paid' | 'failed';
export type NormalRefundState = 'pending' | 'processed' | 'failed';

export function normalizeRazorpay(order: { status: string }, lastPayment?: { status: string }): NormalState {
  if (order.status === 'paid') return 'paid';
  if (!lastPayment) return 'created';
  if (lastPayment.status === 'failed') return 'failed';
  if (lastPayment.status === 'created') return 'pending';
  return lastPayment.status === 'authorized' ? 'pending' : 'paid';
}

export function normalizePhonePe(state: string, attempts: number): NormalState {
  if (state === 'COMPLETED') return 'paid';
  if (state === 'FAILED') return 'failed';
  return attempts === 0 ? 'created' : 'pending';
}

export function normalizeCashfree(orderStatus: string, payments: readonly { payment_status: string }[]): NormalState {
  if (orderStatus === 'PAID') return 'paid';
  const last = payments[0];
  if (!last) return 'created';
  if (last.payment_status === 'PENDING') return 'pending';
  return last.payment_status === 'SUCCESS' ? 'paid' : 'failed';
}

export function normalizePayu(status: string | undefined): NormalState {
  if (!status || status === 'Not Found') return 'created';
  if (status === 'success') return 'paid';
  return status === 'pending' ? 'pending' : 'failed';
}

export function normalizePaytm(resultStatus: string, resultCode: string): NormalState {
  if (resultStatus === 'TXN_SUCCESS') return 'paid';
  if (resultStatus === 'TXN_FAILURE') return 'failed';
  return resultCode === '402' ? 'created' : 'pending';
}

export function normalizeCcavenue(orderStatus: string): NormalState {
  if (['Successful', 'Shipped', 'Refunded', 'Success'].includes(orderStatus)) return 'paid';
  if (['Unsuccessful', 'Aborted', 'Failure', 'Invalid', 'Cancelled'].includes(orderStatus)) return 'failed';
  return orderStatus === 'Initiated' ? 'created' : 'pending';
}

export function normalizeJuspay(status: string): NormalState {
  if (status === 'CHARGED' || status === 'AUTO_REFUNDED') return 'paid';
  if (status === 'NEW' || status === 'CREATED') return 'created';
  if (/FAILED|DECLINED/.test(status)) return 'failed';
  return 'pending';
}

export function normalizePinelabs(status: string): NormalState {
  if (['PROCESSED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(status)) return 'paid';
  if (status === 'CREATED') return 'created';
  if (status === 'FAILED' || status === 'CANCELLED') return 'failed';
  return 'pending';
}

export function normalizeZaakpay(status: string | undefined): NormalState {
  if (status === 'SUCCESS' || status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED') return 'paid';
  if (status === 'INITIATED') return 'created';
  if (status === 'FAILED' || status === 'CANCELLED') return 'failed';
  return 'pending';
}

export function normalizeBilldesk(authStatus: string | undefined): NormalState {
  if (authStatus === '0300') return 'paid';
  if (authStatus === '0399') return 'failed';
  return authStatus === undefined ? 'created' : 'pending';
}

export function normalizeAirpay(status: string | undefined, apTransactionId: string | undefined): NormalState {
  if (status === '200') return 'paid';
  if (status === '400' || status === '401') return 'failed';
  return apTransactionId ? 'pending' : 'created';
}

export function normalizeStripe(status: string, hasPaymentError: boolean): NormalState {
  if (status === 'succeeded') return 'paid';
  if (status === 'processing') return 'pending';
  if (status === 'canceled' || hasPaymentError) return 'failed';
  return 'created';
}

export function normalizePaypal(orderStatus: string, captureStatus: string | undefined): NormalState {
  if (orderStatus !== 'COMPLETED') return orderStatus === 'APPROVED' ? 'pending' : orderStatus === 'VOIDED' ? 'failed' : 'created';
  if (captureStatus === 'DECLINED') return 'failed';
  return captureStatus === 'PENDING' ? 'pending' : 'paid';
}

export function normalizeRefund(state: string): NormalRefundState {
  const s = state.toUpperCase();
  if (['PROCESSED', 'COMPLETED', 'SUCCESS', 'TXN_SUCCESS', 'REFUNDED'].includes(s)) return 'processed';
  if (['FAILED', 'CANCELLED', 'TXN_FAILURE', 'FAILURE'].includes(s)) return 'failed';
  return 'pending';
}
