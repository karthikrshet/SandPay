// Scheduled resolutions for pending payments: a UPI collect request the customer approves
// a few seconds later, or a late_success chaos payment. The schedule lives in payment
// notes (so it survives restarts and time travel) and the server applies it in tick().
import type { Engine, Payment } from '@sandpay/core';
import { findOutcome } from './outcomes.ts';

export const RESOLVE_AT_NOTE = 'sandpay_resolve_at';
export const RESOLVE_OUTCOME_NOTE = 'sandpay_resolve_outcome';

/** Notes that schedule a pending payment to resolve to `outcomeId` at `at` (unix seconds). */
export const scheduleNotes = (at: number, outcomeId: string): Record<string, string> => ({ [RESOLVE_AT_NOTE]: String(at), [RESOLVE_OUTCOME_NOTE]: outcomeId });

export function isDue(payment: Payment, now: number): boolean {
  const at = Number(payment.notes[RESOLVE_AT_NOTE]);
  return payment.status === 'created' && Number.isFinite(at) && at <= now;
}

/** Resolves every pending payment whose schedule is due. Returns the payments resolved. */
export function resolveDuePayments(engine: Engine): Payment[] {
  const now = engine.now();
  const resolved: Payment[] = [];
  for (const payment of engine.listPendingPayments().reverse()) {
    if (!isDue(payment, now)) continue;
    const outcome = findOutcome(String(payment.notes[RESOLVE_OUTCOME_NOTE] ?? 'success'))?.outcome ?? { kind: 'success' as const };
    if (outcome.kind === 'pending') continue;
    resolved.push(engine.resolvePendingPayment(payment.id, outcome));
  }
  return resolved;
}
