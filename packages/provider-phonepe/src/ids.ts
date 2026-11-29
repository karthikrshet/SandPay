// PhonePe shows its own ids (OMO… for orders, OM… for transactions, OMR… for refunds).
// SandPay derives them from engine ids, so they are stable and reversible.

const swap = (id: string, from: string, to: string): string | null => (id.startsWith(from) ? to + id.slice(from.length) : null);

export const toOrderId = (orderId: string): string => swap(orderId, 'order_', 'OMO') ?? orderId;
export const fromOrderId = (phonepeId: string): string | null => swap(phonepeId, 'OMO', 'order_');

export const toTransactionId = (paymentId: string): string => swap(paymentId, 'pay_', 'OM') ?? paymentId;

export const toRefundId = (refundId: string): string => swap(refundId, 'rfnd_', 'OMR') ?? refundId;
