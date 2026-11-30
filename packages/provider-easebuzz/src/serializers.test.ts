import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { responseHash } from './hash.ts';
import { modeOf, responseFields, statusOf } from './serializers.ts';

const setup = () => {
  const engine = createEngine({ seed: 'ezb' });
  const order = engine.createOrder({ amount: 1000, receipt: 'EZ-1', gateway: 'easebuzz', meta: { key: 'K', amount: '10.0', productinfo: 'P', firstname: 'F', email: 'e@x.in', phone: '9999999999', udf1: 'cart' } });
  return { engine, order };
};

describe('Easebuzz serializers', () => {
  it('returns fields with a verifiable reverse hash', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    const fields = responseFields(order, payment, 'S');
    expect(fields).toMatchObject({ status: 'success', mode: 'UPI', upi_va: 'a1@ybl', amount: '10.0', udf1: 'cart', error_Message: 'Successful Transaction' });
    expect(fields.easepayid).toMatch(/^E\d{12}$/);
    expect(fields.hash).toBe(responseHash({ key: 'K', txnid: 'EZ-1', amount: '10.0', productinfo: 'P', firstname: 'F', email: 'e@x.in', udf1: 'cart', status: 'success' }, 'S'));
  });

  it('maps statuses and modes', () => {
    const { engine, order } = setup();
    const cancel = engine.attemptPayment({ orderId: order.id, method: 'wallet', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason: 'payment_cancelled' } } });
    expect([statusOf(cancel), modeOf(cancel)]).toEqual(['userCancelled', 'MW']);
    const pending = engine.attemptPayment({ orderId: order.id, method: 'cardless_emi', outcome: { kind: 'pending' } });
    expect([statusOf(pending), modeOf(pending)]).toEqual(['pending', 'CLEMI']);
  });
});
