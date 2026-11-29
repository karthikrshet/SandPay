import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { callbackAuthorization } from './signatures.ts';
import { phonepeWebhookFormat } from './webhook-format.ts';

const setup = () => {
  const engine = createEngine({ seed: 'pp-webhooks', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const format = phonepeWebhookFormat(engine, 'SANDPAYTESTMID');
  const messages: { name: string; payload: unknown }[] = [];
  engine.subscribe((event: AnyEvent) => {
    const message = format.format(event);
    if (message) messages.push(message);
  });
  return { engine, format, messages };
};

describe('PhonePe callbacks', () => {
  it('sends checkout.order.completed with the order status payload', () => {
    const { engine, messages } = setup();
    const order = engine.createOrder({ amount: 1000, receipt: 'MO-1', gateway: 'phonepe' });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    expect(messages.map((m) => m.name)).toEqual(['checkout.order.completed']);
    expect(messages[0]?.payload).toMatchObject({ type: 'CHECKOUT_ORDER_COMPLETED', event: 'checkout.order.completed', payload: { merchantId: 'SANDPAYTESTMID', merchantOrderId: 'MO-1', state: 'COMPLETED', amount: 1000 } });
  });

  it('sends checkout.order.failed for a failed attempt on an unpaid order', () => {
    const { engine, messages } = setup();
    const order = engine.createOrder({ amount: 1000, receipt: 'MO-2', gateway: 'phonepe' });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'X', description: 'd', source: 'customer', step: 's', reason: 'incorrect_pin' } } });
    expect(messages[0]).toMatchObject({ name: 'checkout.order.failed', payload: { payload: { state: 'FAILED', detailedErrorCode: 'ZM' } } });
  });

  it('sends refund accepted and completed callbacks', () => {
    const { engine, messages } = setup();
    const order = engine.createOrder({ amount: 1000, receipt: 'MO-3', gateway: 'phonepe' });
    const payment = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    engine.createRefund(payment.id, { amount: 300, receipt: 'MR-3' });
    expect(messages.map((m) => m.name)).toEqual(['checkout.order.completed', 'pg.refund.accepted', 'pg.refund.completed']);
    expect(messages[2]?.payload).toMatchObject({ payload: { merchantRefundId: 'MR-3', originalMerchantOrderId: 'MO-3', state: 'COMPLETED', amount: 300 } });
  });

  it('ignores events that PhonePe does not call back for', () => {
    const { engine, messages } = setup();
    engine.createOrder({ amount: 1000, gateway: 'phonepe' });
    engine.createCustomer({ name: 'x' });
    expect(messages).toEqual([]);
  });

  it('signs with SHA256(username:password) unless the delivery is unsigned', () => {
    const { format } = setup();
    expect(format.headers('{}', 'merchant:secret', 'evt_1')).toEqual({ 'content-type': 'application/json', authorization: callbackAuthorization('merchant', 'secret') });
    expect(format.headers('{}', 'merchant:secret', 'evt_1', { signed: false })).not.toHaveProperty('authorization');
  });
});
