import { createEngine, type AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature } from './signatures.ts';
import { cashfreeWebhookFormat } from './webhook-format.ts';

const setup = () => {
  const engine = createEngine({ seed: 'cf-webhooks', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const format = cashfreeWebhookFormat(engine);
  const messages: { name: string; payload: unknown }[] = [];
  engine.subscribe((event: AnyEvent) => {
    const message = format.format(event);
    if (message) messages.push(message);
  });
  const order = engine.createOrder({ amount: 1000, receipt: 'cf_1', gateway: 'cashfree', meta: { customer: JSON.stringify({ customer_id: 'c1', customer_phone: '9999999999' }) } });
  return { engine, format, messages, order };
};

describe('Cashfree webhooks', () => {
  it('sends PAYMENT_SUCCESS_WEBHOOK with order, payment and customer', () => {
    const { engine, messages, order } = setup();
    engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    expect(messages.map((m) => m.name)).toEqual(['PAYMENT_SUCCESS_WEBHOOK']);
    expect(messages[0]?.payload).toMatchObject({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'cf_1', order_amount: 10 }, payment: { payment_status: 'SUCCESS', payment_group: 'upi' }, customer_details: { customer_id: 'c1' }, payment_gateway_details: { gateway_name: 'CASHFREE' } } });
  });

  it('separates user drops from failures', () => {
    const { engine, messages, order } = setup();
    const fail = (reason: string) => engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason } } });
    fail('payment_cancelled');
    fail('insufficient_funds');
    expect(messages.map((m) => m.name)).toEqual(['PAYMENT_USER_DROPPED_WEBHOOK', 'PAYMENT_FAILED_WEBHOOK']);
  });

  it('sends REFUND_STATUS_WEBHOOK when a refund settles', () => {
    const { engine, messages, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    engine.createRefund(payment.id, { receipt: 'rf_1' });
    expect(messages.at(-1)).toMatchObject({ name: 'REFUND_STATUS_WEBHOOK', payload: { data: { refund: { refund_id: 'rf_1', refund_status: 'SUCCESS' } } } });
  });

  it('signs timestamp + body so merchants can verify', () => {
    const { format } = setup();
    const headers = format.headers('{"x":1}', 'cfsk_secret', 'evt_1');
    expect(headers['x-webhook-version']).toBe('2023-08-01');
    expect(verifyWebhookSignature(headers['x-webhook-signature'], '{"x":1}', headers['x-webhook-timestamp'], 'cfsk_secret')).toBe(true);
    expect(format.headers('{}', 's', 'e', { signed: false })).not.toHaveProperty('x-webhook-signature');
  });
});
