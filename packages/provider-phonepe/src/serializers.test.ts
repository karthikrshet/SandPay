import { createEngine, createManualClock, type PaymentError } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { orderState, serializeOrderStatus, serializeRefundStatus } from './serializers.ts';

const declined: PaymentError = { code: 'BAD_REQUEST_ERROR', description: 'Wrong UPI PIN', source: 'customer', step: 'payment_authentication', reason: 'incorrect_pin' };

const setup = () => {
  const clock = createManualClock(Date.UTC(2026, 10, 29));
  const engine = createEngine({ seed: 'pp-serial', clock, config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 1000, receipt: 'MO-1', gateway: 'phonepe', meta: { metaInfo: JSON.stringify({ udf1: 'cart-9' }) } });
  return { engine, order, clock };
};

describe('PhonePe serializers', () => {
  it('reports a new order as PENDING with no payment details', () => {
    const { engine, order, clock } = setup();
    const body = serializeOrderStatus(order, engine.listPayments({ orderId: order.id }), { details: false, nowMs: clock.now() });
    expect(body).toMatchObject({ orderId: order.id.replace('order_', 'OMO'), state: 'PENDING', amount: 1000, metaInfo: { udf1: 'cart-9' }, paymentDetails: [] });
    expect(body.expireAt).toBe((order.createdAt + 1200) * 1000);
  });

  it('reports a paid order as COMPLETED with the transaction', () => {
    const { engine, order, clock } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const body = serializeOrderStatus(engine.getOrder(order.id), engine.listPayments({ orderId: order.id }), { details: false, nowMs: clock.now() });
    expect(body.state).toBe('COMPLETED');
    expect(body.paymentDetails).toEqual([{ paymentMode: 'UPI_INTENT', transactionId: payment.id.replace('pay_', 'OM'), timestamp: clock.now(), amount: 1000, state: 'COMPLETED' }]);
  });

  it('reports a failed attempt with PhonePe error codes and optional context', () => {
    const { engine, order, clock } = setup();
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: declined } });
    const body = serializeOrderStatus(engine.getOrder(order.id), engine.listPayments({ orderId: order.id }), { details: true, nowMs: clock.now(), errorContext: true });
    expect(body).toMatchObject({ state: 'FAILED', errorCode: 'PAYMENT_ERROR', detailedErrorCode: 'ZM', errorContext: { errorCode: 'INCORRECT_PIN', source: 'CUSTOMER' } });
    expect(body.paymentDetails[0]).toMatchObject({ state: 'FAILED', detailedErrorCode: 'ZM' });
  });

  it('fails orders that expired without an attempt', () => {
    const { engine, order } = setup();
    expect(orderState(order, [], (order.createdAt + 1200) * 1000)).toBe('FAILED');
    const body = serializeOrderStatus(order, engine.listPayments({ orderId: order.id }), { details: false, nowMs: (order.createdAt + 5000) * 1000 });
    expect(body).toMatchObject({ errorCode: 'TXN_AUTO_FAILED', detailedErrorCode: 'TIMED_OUT' });
  });

  it('shows only the latest attempt unless details=true', () => {
    const { engine, order, clock } = setup();
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: declined } });
    engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    const payments = engine.listPayments({ orderId: order.id });
    expect(serializeOrderStatus(engine.getOrder(order.id), payments, { details: false, nowMs: clock.now() }).paymentDetails).toHaveLength(1);
    expect(serializeOrderStatus(engine.getOrder(order.id), payments, { details: true, nowMs: clock.now() }).paymentDetails).toHaveLength(2);
  });

  it('serialises refund status', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const refund = engine.createRefund(payment.id, { amount: 400, receipt: 'MR-1' });
    const body = serializeRefundStatus(refund, engine.getOrder(order.id), engine.getPayment(payment.id));
    expect(body).toMatchObject({ originalMerchantOrderId: 'MO-1', amount: 400, state: 'COMPLETED', refundId: refund.id.replace('rfnd_', 'OMR') });
  });
});

describe('PhonePe payment modes', () => {
  it('names UPI flows and every other method', async () => {
    const { paymentMode } = await import('./serializers.ts');
    const { engine, order } = setup();
    const upi = (upiFlow: 'intent' | 'collect' | 'qr') => engine.attemptPayment({ orderId: engine.createOrder({ amount: 100, gateway: 'phonepe' }).id, method: 'upi', upiFlow, outcome: { kind: 'pending' } });
    expect(['intent', 'collect', 'qr'].map((f) => paymentMode(upi(f as 'qr')))).toEqual(['UPI_INTENT', 'UPI_COLLECT', 'UPI_QR']);
    expect(paymentMode(engine.attemptPayment({ orderId: order.id, method: 'paylater', provider: 'lazypay', outcome: { kind: 'pending' } }))).toBe('PAY_LATER');
  });
});
