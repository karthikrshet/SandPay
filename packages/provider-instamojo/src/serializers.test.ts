import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { paymentId, serializePayment, serializeRefund, serializeRequest } from './serializers.ts';

const BASE = 'http://localhost:4010';

describe('Instamojo serializers', () => {
  it('serialises requests, payments and refunds', () => {
    const engine = createEngine({ seed: 'mojo', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const order = engine.createOrder({ amount: 4900, receipt: 'a'.repeat(32), gateway: 'instamojo', meta: { purpose: 'Workshop', buyer_name: 'Asha', email: 'a@x.in', phone: '9999999999', redirect_url: 'http://localhost:3000/r' } });
    expect(serializeRequest(order, [], BASE)).toMatchObject({ id: 'a'.repeat(32), amount: '49.00', status: 'Pending', purpose: 'Workshop', longurl: `${BASE}/@sandpay/${'a'.repeat(32)}/` });
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    expect(paymentId(payment)).toMatch(/^MOJO[0-9A-Za-z]{16}$/);
    expect(serializeRequest(engine.getOrder(order.id), [payment], BASE)).toMatchObject({ status: 'Completed', payments: [`${BASE}/v2/payments/${paymentId(payment)}/`] });
    expect(serializePayment(payment, order, BASE)).toMatchObject({ status: true, instrument_type: 'UPI', billing_instrument: 'a1@ybl', amount: '49.00', failure: null });
    const refund = engine.createRefund(payment.id, { amount: 900, receipt: 'TX-1', notes: { type: 'QFL', body: 'Not needed' } });
    expect(serializeRefund(refund, engine.getPayment(payment.id))).toMatchObject({ status: 'Refunded', type: 'QFL', refund_amount: '9.00', total_amount: '49.00', transaction_id: 'TX-1' });
  });

  it('reports failures', () => {
    const engine = createEngine();
    const order = engine.createOrder({ amount: 1000, receipt: 'r', gateway: 'instamojo' });
    const failed = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'fail', error: { code: 'x', description: 'Card declined', source: 'bank', step: 's', reason: 'card_declined' } } });
    expect(serializePayment(failed, order, BASE)).toMatchObject({ status: false, failure: { reason: 'card_declined', message: 'Card declined' } });
  });
});
