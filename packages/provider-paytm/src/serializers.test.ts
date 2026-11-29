import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { callbackParams, paymentMode, refundStatusBody, statusBody } from './serializers.ts';

const setup = () => {
  const engine = createEngine({ seed: 'paytm-serial', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 12_345, receipt: 'ORD_1', gateway: 'paytm' });
  return { engine, order };
};

describe('Paytm serializers', () => {
  it('builds callback params for a successful payment', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    const params = callbackParams(order, payment, 'MID1');
    expect(params).toMatchObject({ ORDERID: 'ORD_1', MID: 'MID1', STATUS: 'TXN_SUCCESS', RESPCODE: '01', TXNAMOUNT: '123.45', PAYMENTMODE: 'UPI', CURRENCY: 'INR' });
    expect(params.TXNID).toMatch(/^\d{20}$/);
    expect(params.TXNDATE).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.0$/);
  });

  it('distinguishes cancelled, low-balance and pending payments', () => {
    const { engine, order } = setup();
    const fail = (reason: string) => engine.attemptPayment({ orderId: order.id, method: 'wallet', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason } } });
    expect(callbackParams(order, fail('payment_cancelled'), 'M')).toMatchObject({ STATUS: 'TXN_FAILURE', RESPCODE: '141', PAYMENTMODE: 'PPI' });
    expect(callbackParams(order, fail('insufficient_funds'), 'M').RESPCODE).toBe('235');
    const pending = engine.attemptPayment({ orderId: order.id, method: 'paylater', outcome: { kind: 'pending' } });
    expect(callbackParams(order, pending, 'M')).toMatchObject({ STATUS: 'PENDING', RESPCODE: '400' });
    expect(paymentMode(pending)).toBe('PAYTM_DIGITAL_CREDIT');
  });

  it('builds status bodies, including orders without an attempt', () => {
    const { engine, order } = setup();
    expect(statusBody(order, undefined, 'M')).toMatchObject({ resultInfo: { resultStatus: 'PENDING', resultCode: '402' } });
    const payment = engine.attemptPayment({ orderId: order.id, method: 'netbanking', bank: 'SBIN', outcome: { kind: 'success' } });
    expect(statusBody(order, payment, 'M')).toMatchObject({ resultInfo: { resultStatus: 'TXN_SUCCESS', resultCode: '01' }, paymentMode: 'NB', bankName: 'SBIN', txnType: 'SALE', refundAmt: '0.00' });
  });

  it('builds refund status bodies', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    const refund = engine.createRefund(payment.id, { amount: 2345, receipt: 'REF_1' });
    expect(refundStatusBody(refund, order, engine.getPayment(payment.id), 'M')).toMatchObject({ refId: 'REF_1', refundAmount: '23.45', resultInfo: { resultStatus: 'TXN_SUCCESS', resultCode: '10' } });
  });
});
