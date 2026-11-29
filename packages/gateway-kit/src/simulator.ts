// The payment simulator: when a payment is not driven by a button or a magic value
// (server-to-server UPI collect, "Auto" on the hosted page, load tests), the outcome is
// drawn from configurable odds. Seeded randomness keeps runs reproducible.
import type { TestOutcome } from './outcomes.ts';
import { findOutcome } from './outcomes.ts';

/** Relative weights; they need not sum to 1. */
export interface OutcomeOdds {
  success: number;
  pending: number;
  failure: number;
}

export const DEFAULT_ODDS: OutcomeOdds = { success: 1, pending: 0, failure: 0 };

/** Failure reasons drawn (uniformly) when the simulator picks a failure. */
export const SIMULATED_FAILURES = ['insufficient_funds', 'bank_down', 'upi_pin', 'cancelled'] as const;

export function validateOdds(odds: Partial<OutcomeOdds>): OutcomeOdds {
  const merged = { ...DEFAULT_ODDS, ...odds };
  for (const [key, value] of Object.entries(merged)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new RangeError(`odds.${key} must be a number ≥ 0`);
  }
  if (merged.success + merged.pending + merged.failure === 0) throw new RangeError('at least one of the odds must be above 0');
  return merged;
}

/** Parses "success=0.8,pending=0.1,failure=0.1" (the CLI's --odds flag). */
export function parseOdds(text: string): OutcomeOdds {
  const odds: Partial<OutcomeOdds> = { success: 0, pending: 0, failure: 0 };
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [key, raw] = part.split('=');
    if (key !== 'success' && key !== 'pending' && key !== 'failure') throw new RangeError(`unknown odds key "${key ?? ''}" (use success, pending, failure)`);
    odds[key] = Number(raw);
  }
  return validateOdds(odds);
}

export function rollOutcome(odds: OutcomeOdds, random: { next(): number }): TestOutcome {
  const total = odds.success + odds.pending + odds.failure;
  const roll = random.next() * total;
  const id =
    roll < odds.success
      ? 'success'
      : roll < odds.success + odds.pending
        ? 'pending'
        : (SIMULATED_FAILURES[Math.floor(random.next() * SIMULATED_FAILURES.length)] ?? 'insufficient_funds');
  return findOutcome(id) ?? (findOutcome('success') as TestOutcome);
}
