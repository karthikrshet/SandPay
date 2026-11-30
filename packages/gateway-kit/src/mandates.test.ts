import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { createMandate, executeDebit, findMandate, mandateDebits, mandateState, pauseMandate, resumeMandate, revokeMandate } from './mandates.ts';

const random = { next: () => 0.1 };

describe('mandates', () => {
  const setup = () => {
    const engine = createEngine({ seed: 'mandates', clock: createManualClock(Date.UTC(2026, 10, 30)) });
    const mandate = createMandate(engine, 'cashfree', { reference: 'SUB-1', maxAmount: 50_000, amountType: 'VARIABLE', frequency: 'MONTHLY' });
    return { engine, mandate };
  };

  it('activates on authorisation and debits within the maximum', () => {
    const { engine, mandate } = setup();
    expect(mandateState(engine, mandate)).toBe('pending');
    expect(executeDebit(engine, mandate, { reference: 'D0', amount: 100, random })).toMatchObject({ ok: false, code: 'not_active' });
    engine.attemptPayment({ orderId: mandate.id, method: 'upi', vpa: 'asha@okhdfc', outcome: { kind: 'success' } });
    expect(mandateState(engine, findMandate(engine, 'cashfree', 'SUB-1') ?? mandate)).toBe('active');
    const debit = executeDebit(engine, mandate, { reference: 'D1', amount: 49_900, random });
    expect(debit.ok && debit.payment.captured).toBe(true);
    expect(debit.ok && debit.payment.vpa).toBe('asha@okhdfc');
    expect(executeDebit(engine, mandate, { reference: 'D2', amount: 50_001, random })).toMatchObject({ ok: false, code: 'amount' });
    expect(executeDebit(engine, mandate, { reference: 'D1', amount: 100, random })).toMatchObject({ ok: false, code: 'duplicate' });
    expect(mandateDebits(engine, mandate)).toHaveLength(1);
  });

  it('uses magic paise for failed and pending debits', () => {
    const { engine, mandate } = setup();
    engine.attemptPayment({ orderId: mandate.id, method: 'upi', outcome: { kind: 'success' } });
    const failed = executeDebit(engine, mandate, { reference: 'F', amount: 1051, random });
    const pending = executeDebit(engine, mandate, { reference: 'P', amount: 1052, random });
    expect(failed.ok && failed.payment.status).toBe('failed');
    expect(pending.ok && pending.payment.status).toBe('created');
  });

  it('pauses, resumes, revokes and expires', () => {
    const { engine, mandate } = setup();
    engine.attemptPayment({ orderId: mandate.id, method: 'upi', outcome: { kind: 'success' } });
    expect(mandateState(engine, pauseMandate(engine, mandate))).toBe('paused');
    expect(mandateState(engine, resumeMandate(engine, mandate))).toBe('active');
    engine.advanceTime(366 * 86_400 * 1000);
    expect(mandateState(engine, engine.getOrder(mandate.id))).toBe('expired');
    expect(mandateState(engine, revokeMandate(engine, mandate))).toBe('revoked');
  });
});
