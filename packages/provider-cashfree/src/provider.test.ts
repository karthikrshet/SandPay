import { createEngine, createRandom, NO_API_FAULTS } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { cashfreeProvider } from './provider.ts';

describe('Cashfree provider', () => {
  it('accepts only TEST app ids', () => {
    const provider = cashfreeProvider();
    expect(provider.isTestKeyId('TEST_X')).toBe(true);
    expect(provider.isTestKeyId('12345')).toBe(false);
    expect(() => cashfreeProvider({ credentials: [{ id: 'LIVE1', secret: 's' }] })).toThrow();
  });

  it("sends webhooks to the order's notify_url", () => {
    const engine = createEngine();
    const provider = cashfreeProvider();
    const context = { engine, keys: [], accountId: 'a', publicUrl: () => '', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('x') };
    const order = engine.createOrder({ amount: 100, gateway: 'cashfree', meta: { notifyUrl: 'http://localhost:3000/hook' } });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const captured = engine.events.find((e) => e.type === 'payment.captured');
    expect(captured && provider.callbackTargets?.(captured, context)).toEqual([{ id: 'notify_http://localhost:3000/hook', url: 'http://localhost:3000/hook', secret: 'cfsk_ma_test_sandpay_secret', gateway: 'cashfree' }]);
    const plain = engine.createOrder({ amount: 100 });
    const created = engine.events.find((e) => e.type === 'order.created' && e.data.order.id === plain.id);
    expect(created && provider.callbackTargets?.(created, context)).toEqual([]);
  });
});
