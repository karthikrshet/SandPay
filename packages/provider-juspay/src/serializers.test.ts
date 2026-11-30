import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { orderStatus, serializeOrder } from './serializers.ts';

describe('Juspay serializers', () => {
  it('reports order states with status ids', () => {
    const engine = createEngine({ seed: 'jp', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const order = engine.createOrder({ amount: 10_000, receipt: 'JP-1', gateway: 'juspay', meta: { customer_id: 'c1' } });
    expect(serializeOrder(order, [], [], 'sandpay_test')).toMatchObject({ status: 'NEW', status_id: 10, amount: 100, order_id: 'JP-1', refunds: [] });
    const pending = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'pending' } });
    expect(orderStatus(order, pending)).toBe('PENDING_VBV');
    const failed = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason: 'incorrect_pin' } } });
    expect(orderStatus(order, failed)).toBe('AUTHENTICATION_FAILED');
    const paid = engine.attemptPayment({ orderId: order.id, method: 'card', cardNetwork: 'Visa', outcome: { kind: 'success' } });
    const refund = engine.createRefund(paid.id, { receipt: 'U1' });
    const body = serializeOrder(engine.getOrder(order.id), engine.listPayments({ orderId: order.id }), [refund], 'sandpay_test');
    expect(body).toMatchObject({ status: 'CHARGED', status_id: 21, payment_method_type: 'CARD', payment_method: 'VISA', refunded: true, amount_refunded: 100, refunds: [{ unique_request_id: 'U1', status: 'SUCCESS' }] });
  });
});
