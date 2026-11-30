import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { orderStatusBody, responseFields, transDate, trackerStatus } from './serializers.ts';

const setup = () => {
  const engine = createEngine({ seed: 'ccav', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 150_000, receipt: 'CC-1', gateway: 'ccavenue', meta: { billing_name: 'Asha', merchant_param1: 'cart-7' } });
  return { engine, order };
};

describe('CCAvenue serializers', () => {
  it('builds encResp fields for a success', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'card', cardType: 'debit', cardNetwork: 'RuPay', outcome: { kind: 'success' } });
    expect(responseFields(order, payment)).toMatchObject({ order_id: 'CC-1', order_status: 'Success', payment_mode: 'Debit Card', card_name: 'RuPay', amount: '1500.00', merchant_param1: 'cart-7', billing_name: 'Asha', status_message: 'Y' });
    expect(responseFields(order, payment).tracking_id).toMatch(/^\d{12}$/);
  });

  it('distinguishes aborted, failed and awaited payments', () => {
    const { engine, order } = setup();
    const fail = (reason: string) => engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'Declined', source: 'bank', step: 's', reason } } });
    expect(responseFields(order, fail('payment_cancelled')).order_status).toBe('Aborted');
    expect(responseFields(order, fail('insufficient_funds'))).toMatchObject({ order_status: 'Failure', failure_message: 'Declined' });
    expect(responseFields(order, engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'pending' } })).order_status).toBe('Awaited');
  });

  it('reports tracker statuses including refunds', () => {
    const { engine, order } = setup();
    expect(trackerStatus(undefined)).toBe('Initiated');
    const payment = engine.attemptPayment({ orderId: order.id, method: 'netbanking', bank: 'SBIN', outcome: { kind: 'success' } });
    expect(orderStatusBody(order, payment)).toMatchObject({ order_no: 'CC-1', order_status: 'Successful', order_amt: 1500, status: 0 });
    engine.createRefund(payment.id, { amount: 10_000 });
    expect(trackerStatus(engine.getPayment(payment.id))).toBe('Shipped');
    engine.createRefund(payment.id);
    expect(trackerStatus(engine.getPayment(payment.id))).toBe('Refunded');
  });

  it('formats dates in IST', () => {
    expect(transDate(Date.UTC(2026, 10, 29, 18, 29, 1) / 1000)).toBe('29/11/2026 23:59:01');
  });
});
