import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { AUTH_STATUS, REFUND_STATUS, serializeOrder, serializeRefund, serializeTransaction } from './serializers.ts';

describe('BillDesk serializers', () => {
  const engine = createEngine({ seed: 'bd-ser', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 30_000, receipt: 'BD-1', gateway: 'billdesk', meta: { ru: 'http://x.in/r' } });

  it('builds orders with a redirect link', () => {
    expect(serializeOrder(order, 'MID', { href: 'http://h/pay', rdata: 'r' })).toMatchObject({ objectid: 'order', orderid: 'BD-1', amount: '300.00', currency: '356', status: 'ACTIVE', links: [{ rel: 'redirect', parameters: { mercid: 'MID', rdata: 'r' } }] });
  });

  it('reports transactions and refunds with BillDesk status codes', () => {
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    expect(serializeTransaction(order, payment, 'MID')).toMatchObject({ auth_status: AUTH_STATUS.success, amount: '300.00', payment_method_type: 'upi' });
    const refund = engine.createRefund(payment.id, { amount: 5_000, receipt: 'BR-1' });
    expect(serializeRefund(engine.getRefund(refund.id), order, payment, 'MID')).toMatchObject({ refund_amount: '50.00', refund_status: REFUND_STATUS.success, merc_refund_ref_no: 'BR-1' });
  });
});
