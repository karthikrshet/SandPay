import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { istTime, numericId, paymentGroup, paymentMethod, paymentStatus } from './format.ts';

describe('Cashfree formats', () => {
  it('derives stable 10-digit numeric ids', () => {
    expect(numericId('pay_Abc123')).toMatch(/^\d{10}$/);
    expect(numericId('pay_Abc123')).toBe(numericId('pay_Abc123'));
    expect(numericId('pay_Abc124')).not.toBe(numericId('pay_Abc123'));
  });

  it('formats IST timestamps', () => {
    expect(istTime(Date.UTC(2026, 10, 29, 18, 29, 1) / 1000)).toBe('2026-11-29T23:59:01+05:30');
  });

  it('maps statuses, groups and method objects', () => {
    const engine = createEngine();
    const order = () => engine.createOrder({ amount: 100, gateway: 'cashfree' }).id;
    const upi = engine.attemptPayment({ orderId: order(), method: 'upi', upiFlow: 'collect', vpa: 'a1@ybl', outcome: { kind: 'success' } });
    expect([paymentStatus(upi), paymentGroup(upi)]).toEqual(['SUCCESS', 'upi']);
    expect(paymentMethod(upi, null)).toEqual({ upi: { channel: 'collect', upi_id: 'a1@ybl' } });
    const debit = engine.attemptPayment({ orderId: order(), method: 'card', cardType: 'debit', cardNetwork: 'RuPay', outcome: { kind: 'success' } });
    expect(paymentGroup(debit)).toBe('debit_card');
    expect(paymentMethod(debit, null).card).toMatchObject({ card_network: 'rupay', card_type: 'debit_card' });
    const bnpl = engine.attemptPayment({ orderId: order(), method: 'paylater', provider: 'lazypay', outcome: { kind: 'pending' } });
    expect([paymentStatus(bnpl), paymentGroup(bnpl)]).toEqual(['PENDING', 'pay_later']);
    const dropped = engine.attemptPayment({ orderId: order(), method: 'upi', outcome: { kind: 'fail', error: { code: 'x', description: 'd', source: 'customer', step: 's', reason: 'payment_cancelled' } } });
    expect(paymentStatus(dropped)).toBe('USER_DROPPED');
    const held = engine.attemptPayment({ orderId: order(), method: 'card', outcome: { kind: 'authorize_only' } });
    expect(paymentStatus(engine.releaseAuthorization(held.id))).toBe('VOID');
  });
});
