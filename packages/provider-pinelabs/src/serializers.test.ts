import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { orderStatus, pluralOrderId, serializeOrder, serializeRefund } from './serializers.ts';

describe('Plural serializers', () => {
  it('walks an order through Plural statuses', () => {
    const engine = createEngine({ seed: 'pl', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const order = engine.createOrder({ amount: 50_000, receipt: 'PL-1', gateway: 'pinelabs' });
    expect(pluralOrderId(order)).toMatch(/^v1-\d{10}-aa-\w{6}$/);
    expect(orderStatus(order, [])).toBe('CREATED');
    const pending = engine.attemptPayment({ orderId: order.id, method: 'upi', upiFlow: 'collect', vpa: 'a1@ybl', outcome: { kind: 'pending' } });
    expect(orderStatus(order, [pending])).toBe('PENDING');
    const paid = engine.resolvePendingPayment(pending.id, { kind: 'success' });
    const body = serializeOrder(engine.getOrder(order.id), [paid], 'SANDPAY_MID');
    expect(body).toMatchObject({ status: 'PROCESSED', order_amount: { value: 50_000, currency: 'INR' }, payments: [{ status: 'PROCESSED', payment_method: 'UPI', payment_option: { upi_details: { txn_mode: 'COLLECT', payer: { vpa: 'a1@ybl' } } } }] });
    const refund = engine.createRefund(paid.id, { amount: 10_000, receipt: 'R1' });
    expect(orderStatus(order, [engine.getPayment(paid.id)])).toBe('PARTIALLY_REFUNDED');
    expect(serializeRefund(refund, order, 'SANDPAY_MID')).toMatchObject({ type: 'REFUND', status: 'PROCESSED', merchant_order_reference: 'R1', parent_order_id: pluralOrderId(order) });
  });
});
