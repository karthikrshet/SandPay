// Recurring mandates (UPI AutoPay, card and eNACH e-mandates) on top of the engine, shared by
// the gateways that offer them. A mandate is an order (meta.kind = 'mandate') whose payment is
// the customer's authorisation; each merchant-initiated debit is its own order
// (meta.kind = 'mandate_debit', meta.mandate = the mandate order id). Everything stays in the
// event log, so time travel and replays keep working.
//
// Debits need no customer, so tests pick the outcome by amount: paise ending in .51 fail
// (insufficient funds), .52 stay pending; everything else follows the simulator odds.
import type { Engine, GatewayId, Order, Payment, PaymentOutcome } from '@sandpay/core';
import { findOutcome, type TestOutcome } from './outcomes.ts';
import { rollOutcome, type OutcomeOdds } from './simulator.ts';

export const MANDATE_FREQUENCIES = ['DAILY', 'WEEKLY', 'FORTNIGHTLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'HALFYEARLY', 'YEARLY', 'ASPRESENTED'] as const;
export type MandateFrequency = (typeof MANDATE_FREQUENCIES)[number];
export type MandateState = 'pending' | 'active' | 'failed' | 'paused' | 'revoked' | 'expired';

export interface MandateSpec {
  /** The merchant's id for the mandate (subscription id); unique per gateway. */
  reference: string;
  maxAmount: number;
  amountType: 'FIXED' | 'VARIABLE';
  frequency: MandateFrequency;
  /** Unix seconds; defaults to now and a year from now. */
  startAt?: number;
  endAt?: number;
  /** What the customer pays to authorise (paise). Defaults to ₹1. */
  authAmount?: number;
  meta?: Record<string, string>;
}

export const MAGIC_DEBIT_PAISE: Readonly<Record<number, string>> = { 51: 'insufficient_funds', 52: 'pending' };

export const isMandate = (order: Order | undefined, gateway: GatewayId): order is Order => order?.gateway === gateway && order.meta?.kind === 'mandate';

export function createMandate(engine: Engine, gateway: GatewayId, spec: MandateSpec): Order {
  const now = engine.now();
  return engine.createOrder({
    amount: spec.authAmount ?? 100,
    receipt: spec.reference,
    gateway,
    meta: {
      ...spec.meta,
      kind: 'mandate',
      maxAmount: String(spec.maxAmount),
      amountType: spec.amountType,
      frequency: spec.frequency,
      startAt: String(spec.startAt ?? now),
      endAt: String(spec.endAt ?? now + 365 * 86_400),
    },
  });
}

export function findMandate(engine: Engine, gateway: GatewayId, reference: string): Order | undefined {
  const order = engine.findOrderByReference(gateway, reference);
  return isMandate(order, gateway) ? order : undefined;
}

/** The authorisation payment (captured if the customer approved). */
export function mandateAuthorization(engine: Engine, mandate: Order): Payment | undefined {
  const payments = engine.listPayments({ orderId: mandate.id });
  return payments.find((p) => p.captured) ?? payments[0];
}

export function mandateState(engine: Engine, mandate: Order): MandateState {
  if (mandate.meta?.revokedAt) return 'revoked';
  const auth = mandateAuthorization(engine, mandate);
  if (!auth) return engine.now() > Number(mandate.meta?.endAt ?? Infinity) ? 'expired' : 'pending';
  if (!auth.captured) return auth.status === 'failed' ? 'failed' : 'pending';
  if (engine.now() > Number(mandate.meta?.endAt ?? Infinity)) return 'expired';
  return mandate.meta?.pausedAt ? 'paused' : 'active';
}

export const revokeMandate = (engine: Engine, mandate: Order, by: 'merchant' | 'customer' = 'merchant'): Order => engine.updateOrderMeta(mandate.id, { revokedAt: String(engine.now()), revokedBy: by });
export const pauseMandate = (engine: Engine, mandate: Order): Order => engine.updateOrderMeta(mandate.id, { pausedAt: String(engine.now()) });
export const resumeMandate = (engine: Engine, mandate: Order): Order => engine.updateOrderMeta(mandate.id, { pausedAt: '' });

export function mandateDebits(engine: Engine, mandate: Order): Order[] {
  return engine.listOrders().filter((o) => o.gateway === mandate.gateway && o.meta?.kind === 'mandate_debit' && o.meta.mandate === mandate.id);
}

export function findDebit(engine: Engine, gateway: GatewayId, reference: string): Order | undefined {
  const order = engine.findOrderByReference(gateway, reference);
  return order?.meta?.kind === 'mandate_debit' ? order : undefined;
}

export const debitPayment = (engine: Engine, debit: Order): Payment | undefined => {
  const payments = engine.listPayments({ orderId: debit.id });
  return payments.find((p) => p.captured) ?? payments[0];
};

export type DebitResult = { ok: true; debit: Order; payment: Payment } | { ok: false; code: 'not_active' | 'amount' | 'duplicate'; message: string };

export function debitOutcome(amount: number, odds: OutcomeOdds | null | undefined, random: { next(): number }): TestOutcome {
  const magic = MAGIC_DEBIT_PAISE[amount % 100];
  if (magic) return findOutcome(magic) as TestOutcome;
  return odds ? rollOutcome(odds, random) : (findOutcome('success') as TestOutcome);
}

export type DebitOrderResult = { ok: true; debit: Order } | { ok: false; code: 'not_active' | 'amount' | 'duplicate'; message: string };

/** Validates and records a debit without charging it (PhonePe notify, pre-debit notices). */
export function createDebit(engine: Engine, mandate: Order, input: { reference: string; amount: number; meta?: Record<string, string> }): DebitOrderResult {
  const gateway = mandate.gateway ?? 'razorpay';
  const state = mandateState(engine, mandate);
  if (state !== 'active') return { ok: false, code: 'not_active', message: `The mandate is ${state}, not active` };
  const max = Number(mandate.meta?.maxAmount ?? 0);
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return { ok: false, code: 'amount', message: 'Debit amount must be a positive amount' };
  if (mandate.meta?.amountType === 'FIXED' ? input.amount !== max : input.amount > max) return { ok: false, code: 'amount', message: mandate.meta?.amountType === 'FIXED' ? 'A FIXED mandate debits exactly its amount' : 'Debit amount exceeds the mandate maximum' };
  if (engine.findOrderByReference(gateway, input.reference)) return { ok: false, code: 'duplicate', message: 'Duplicate debit reference' };
  const debit = engine.createOrder({ amount: input.amount, receipt: input.reference, gateway, autoCapture: true, meta: { ...input.meta, kind: 'mandate_debit', mandate: mandate.id } });
  return { ok: true, debit };
}

/** Charges a recorded debit with the mandate's instrument. */
export function attemptDebit(engine: Engine, debit: Order, options: { odds?: OutcomeOdds | null; random: { next(): number } }): Payment {
  const mandate = engine.getOrder(debit.meta?.mandate ?? '');
  const auth = mandateAuthorization(engine, mandate);
  const outcome: PaymentOutcome = debitOutcome(debit.amount, options.odds, options.random).outcome;
  return engine.attemptPayment({ orderId: debit.id, method: auth?.method ?? 'upi', outcome, ...(auth?.vpa && { vpa: auth.vpa }), ...(auth?.method === 'upi' && { upiFlow: 'collect' as const }) });
}

/** A merchant-initiated debit against an active mandate, charged at once. */
export function executeDebit(engine: Engine, mandate: Order, input: { reference: string; amount: number; odds?: OutcomeOdds | null; random: { next(): number }; meta?: Record<string, string> }): DebitResult {
  const created = createDebit(engine, mandate, input);
  if (!created.ok) return created;
  return { ok: true, debit: created.debit, payment: attemptDebit(engine, created.debit, input) };
}
