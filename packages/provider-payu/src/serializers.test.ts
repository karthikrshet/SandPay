import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { responseHash } from './hash.ts';
import { modeOf, requestOf, responseFields, verifyEntry } from './serializers.ts';

const setup = () => {
  const engine = createEngine({ seed: 'payu-serial' });
  const order = engine.createOrder({
    amount: 1000,
    receipt: 'TXN1',
    gateway: 'payu',
    meta: { key: 'sp_test_key', amount: '10', productinfo: 'Book', firstname: 'Karthik', email: 'k@example.com', phone: '9999999999', udf1: 'cart-1', surl: 'http://localhost:3000/ok', furl: 'http://localhost:3000/fail' },
  });
  return { engine, order };
};

describe('PayU response fields', () => {
  it('keeps the amount string the merchant sent, for the reverse hash', () => {
    const { order } = setup();
    expect(requestOf(order)).toMatchObject({ amount: '10', txnid: 'TXN1', udf1: 'cart-1' });
  });

  it('posts success fields with a verifiable reverse hash', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    const fields = responseFields(engine.getOrder(order.id), payment, 'sp_test_salt');
    expect(fields).toMatchObject({ status: 'success', unmappedstatus: 'captured', mode: 'UPI', bankcode: 'UPI', error: 'E000', error_Message: 'No Error', amount: '10', udf1: 'cart-1' });
    expect(fields.mihpayid).toMatch(/^\d{11}$/);
    expect(fields.hash).toBe(responseHash({ ...requestOf(order), status: 'success' }, 'sp_test_salt'));
  });

  it('reports failures with PayU error codes', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'card', cardType: 'debit', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'bank', step: 's', reason: 'insufficient_funds' } } });
    expect(responseFields(order, payment, 's')).toMatchObject({ status: 'failure', unmappedstatus: 'failed', mode: 'DC', error: 'E308', error_Message: 'Insufficient Balance', net_amount_debit: '0' });
  });

  it('maps every method to a PayU mode', () => {
    const { engine, order } = setup();
    const p = (input: object) => engine.attemptPayment({ orderId: order.id, outcome: { kind: 'pending' }, method: 'upi', ...input });
    expect(['netbanking', 'wallet', 'emi', 'paylater', 'bank_transfer'].map((method) => modeOf(p({ method })))).toEqual(['NB', 'CASH', 'EMI', 'BNPL', 'NEFT']);
  });

  it('builds verify_payment entries', () => {
    const { engine, order } = setup();
    const payment = engine.attemptPayment({ orderId: order.id, method: 'netbanking', bank: 'SBIN', outcome: { kind: 'success' } });
    expect(verifyEntry(engine.getOrder(order.id), payment)).toMatchObject({ txnid: 'TXN1', status: 'success', mode: 'NB', bankcode: 'SBIB', net_amount_debit: 10, Settled_At: '0000-00-00 00:00:00' });
  });
});
