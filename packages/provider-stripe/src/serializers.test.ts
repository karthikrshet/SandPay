import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { intentStatus, serializeIntent, serializeRefund, serializeSession } from './serializers.ts';

describe('Stripe serializers', () => {
  const engine = createEngine({ seed: 'st-ser', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });

  it('walks a PaymentIntent through its statuses', () => {
    const order = engine.createOrder({ amount: 2000, currency: 'USD', receipt: 'S-1', gateway: 'stripe', meta: { confirmed: '1', return_url: 'http://x.in/r', metadata: '{"cart":"7"}' } });
    expect(serializeIntent(order, [], 'http://pay')).toMatchObject({ status: 'requires_action', currency: 'usd', metadata: { cart: '7' }, next_action: { redirect_to_url: { url: 'http://pay', return_url: 'http://x.in/r' } } });
    const failed = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'fail', error: { code: 'BAD_REQUEST_ERROR', description: 'Declined', source: 'bank', step: 'payment_authorization', reason: 'card_declined' } } });
    expect(serializeIntent(order, [failed], '')).toMatchObject({ status: 'requires_payment_method', last_payment_error: { code: 'card_declined' } });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    expect(intentStatus(engine.getOrder(order.id), [paid, failed])).toBe('succeeded');
    const refund = engine.createRefund(paid.id, { amount: 500 });
    expect(serializeRefund(engine.getRefund(refund.id), order, paid)).toMatchObject({ object: 'refund', amount: 500, status: 'succeeded', currency: 'usd' });
  });

  it('describes open, complete and expired sessions', () => {
    const order = engine.createOrder({ amount: 1500, currency: 'USD', receipt: 'S-2', gateway: 'stripe', meta: { kind: 'session', success_url: 'http://x.in/s' } });
    expect(serializeSession(order, [], 'http://pay', order.createdAt)).toMatchObject({ status: 'open', payment_status: 'unpaid', url: 'http://pay' });
    expect(serializeSession(order, [], 'http://pay', order.createdAt + 90_000)).toMatchObject({ status: 'expired', url: null });
  });
});
