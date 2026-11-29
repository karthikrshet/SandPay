import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { orderStatus, serializeOrder, serializePayment, serializeRefund } from './serializers.ts';

const setup = () => {
  const clock = createManualClock(Date.UTC(2026, 10, 29, 6));
  const engine = createEngine({ seed: 'cf-serial', clock, config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({
    amount: 19_950,
    receipt: 'order_cf_1',
    gateway: 'cashfree',
    meta: { customer: JSON.stringify({ customer_id: 'c1', customer_phone: '9876543210' }), tags: JSON.stringify({ cart: '7' }), session: 'session_abc', returnUrl: 'http://localhost:3000/r?order_id={order_id}' },
  });
  return { engine, order, clock };
};

describe('Cashfree serializers', () => {
  it('serialises an active order with rupee amounts and IST times', () => {
    const { order, engine } = setup();
    const body = serializeOrder(order, engine.now());
    expect(body).toMatchObject({ entity: 'order', order_id: 'order_cf_1', order_amount: 199.5, order_currency: 'INR', order_status: 'ACTIVE', payment_session_id: 'session_abc', order_tags: { cart: '7' } });
    expect(body.cf_order_id).toMatch(/^\d{10}$/);
    expect(body.created_at).toMatch(/\+05:30$/);
    expect(body.customer_details).toMatchObject({ customer_id: 'c1', customer_phone: '9876543210', customer_email: null });
  });

  it('moves orders through PAID, TERMINATED and EXPIRED', () => {
    const { order, engine } = setup();
    expect(orderStatus(order, order.createdAt + 31 * 24 * 3600)).toBe('EXPIRED');
    expect(orderStatus(engine.updateOrderMeta(order.id, { terminated: '1' }), engine.now())).toBe('TERMINATED');
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    expect(orderStatus(engine.getOrder(order.id), engine.now())).toBe('PAID');
  });

  it('serialises successful and failed payments', () => {
    const { order, engine } = setup();
    const failed = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'fail', error: { code: 'x', description: 'Insufficient balance', source: 'bank', step: 's', reason: 'insufficient_funds' } } });
    expect(serializePayment(failed, engine.getOrder(order.id))).toMatchObject({ payment_status: 'FAILED', is_captured: false, error_details: { error_code: 'INSUFFICIENT_FUNDS', error_source: 'bank' }, payment_completion_time: expect.stringMatching(/\+05:30$/) as unknown });
    const ok = engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    expect(serializePayment(ok, engine.getOrder(order.id))).toMatchObject({ payment_status: 'SUCCESS', is_captured: true, payment_amount: 199.5, payment_group: 'upi', payment_message: 'Transaction Success', error_details: null });
  });

  it('serialises refunds', () => {
    const { order, engine } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const refund = engine.createRefund(payment.id, { amount: 5000, receipt: 'rf_1', notes: { note: 'damaged' } });
    expect(serializeRefund(refund, order)).toMatchObject({ refund_id: 'rf_1', refund_amount: 50, refund_status: 'SUCCESS', refund_note: 'damaged', refund_type: 'MERCHANT_INITIATED', entity: 'refund' });
  });
});
