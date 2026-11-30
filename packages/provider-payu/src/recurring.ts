// PayU recurring payments (Standing Instructions / UPI AutoPay) and invoices (payment links),
// approximating PayU's APIs:
// - POST /_payment with si=1 and si_details={billingAmount, billingCycle, billingInterval,
//   paymentStartDate, paymentEndDate, billingLimit?} registers a mandate; the mihpayid of the
//   authorising payment is the authpayuid.
// - postservice commands (sha512(key|command|var1|salt)): si_transaction, check_mandate_status,
//   mandate_revoke, create_invoice and expire_invoice. var1 is JSON for all but expire_invoice.
import type { Engine, Order } from '@sandpay/core';
import { cancelLink, createLink, executeDebit, findLink, linkState, mandateAuthorization, mandateState, numericId, revokeMandate, rupeesToPaise, type MandateFrequency, type MandateSpec, type OutcomeOdds } from '@sandpay/gateway-kit';
import { statusOf } from './serializers.ts';

export const LINK_PATH = '/_sandpay/link/payu';
const CYCLES: Record<string, MandateFrequency> = { DAILY: 'DAILY', WEEKLY: 'WEEKLY', MONTHLY: 'MONTHLY', YEARLY: 'YEARLY', ADHOC: 'ASPRESENTED', ONCE: 'ASPRESENTED' };

const json = (text: string): Record<string, unknown> | null => {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const day = (text: string): number | undefined => {
  const t = Date.parse(`${text}T00:00:00+05:30`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(t) ? Math.floor(t / 1000) : undefined;
};

/** Parses si_details from the checkout form into a mandate spec, or returns an error. */
export function siSpec(siDetails: string | undefined, txnid: string, now: number): Omit<MandateSpec, 'authAmount' | 'meta'> | string {
  const si = json(siDetails ?? '');
  if (!si) return 'si_details must be a JSON object';
  const max = rupeesToPaise(str(si.billingAmount));
  if (max === null || max < 100) return 'si_details.billingAmount is invalid';
  const frequency = CYCLES[str(si.billingCycle).toUpperCase()];
  if (!frequency) return 'si_details.billingCycle must be DAILY, WEEKLY, MONTHLY, YEARLY, ADHOC or ONCE';
  const start = day(str(si.paymentStartDate));
  const end = day(str(si.paymentEndDate));
  if (start === undefined || end === undefined || end <= start || end <= now) return 'si_details.paymentStartDate and paymentEndDate must be YYYY-MM-DD, with the end in the future';
  return { reference: txnid, maxAmount: max, amountType: str(si.billingLimit).toUpperCase() === 'EXACT' ? 'FIXED' : 'VARIABLE', frequency, startAt: start, endAt: end };
}

const mihpayid = (engine: Engine, mandate: Order) => {
  const auth = mandateAuthorization(engine, mandate);
  return auth?.captured ? numericId(auth.id, 11) : null;
};
const findByAuthPayuId = (engine: Engine, id: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'payu' && o.meta?.kind === 'mandate' && mihpayid(engine, o) === id);
const STATES = { pending: 'pending', active: 'active', failed: 'failed', paused: 'paused', revoked: 'revoked', expired: 'expired' } as const;

export function payuRecurringCommand(engine: Engine, command: string, var1: string, ctx: { publicUrl: () => string; random: { next(): number }; odds?: () => OutcomeOdds | null; key: string }): Record<string, unknown> | null {
  switch (command) {
    case 'si_transaction': {
      const v = json(var1);
      if (!v) return { status: 0, message: 'var1 must be JSON' };
      const mandate = findByAuthPayuId(engine, str(v.authpayuid));
      if (!mandate) return { status: 0, message: 'Invalid authpayuid' };
      const amount = rupeesToPaise(str(v.amount));
      const txnid = str(v.txnid);
      if (amount === null || !/^[\w-]{1,25}$/.test(txnid)) return { status: 0, message: 'Invalid amount or txnid' };
      const result = executeDebit(engine, mandate, { reference: txnid, amount, odds: ctx.odds?.() ?? null, random: ctx.random, meta: { key: ctx.key, productinfo: 'SI debit', firstname: mandate.meta?.firstname ?? '', email: str(v.email) || (mandate.meta?.email ?? ''), phone: str(v.phone) || (mandate.meta?.phone ?? '') } });
      if (!result.ok) return { status: 0, message: result.message };
      const status = statusOf(result.payment);
      return { status: 1, message: 'Transaction Processed', details: { [txnid]: { transactionId: txnid, payuId: numericId(result.payment.id, 11), status: status === 'success' ? 'captured' : status, amount: str(v.amount), authpayuid: str(v.authpayuid), field9: status === 'success' ? 'Transaction Completed Successfully' : (result.payment.error?.description ?? 'Pending') } } };
    }
    case 'check_mandate_status': {
      const v = json(var1);
      const mandate = v ? findByAuthPayuId(engine, str(v.authPayuId ?? v.authpayuid)) : undefined;
      if (!mandate) return { status: 0, message: 'Mandate not found' };
      return { status: STATES[mandateState(engine, mandate)], authpayuid: mihpayid(engine, mandate), billingAmount: (Number(mandate.meta?.maxAmount ?? 0) / 100).toFixed(2), billingCycle: mandate.meta?.frequency, paymentEndDate: new Date(Number(mandate.meta?.endAt ?? 0) * 1000).toISOString().slice(0, 10) };
    }
    case 'mandate_revoke': {
      const v = json(var1);
      const mandate = v ? findByAuthPayuId(engine, str(v.authPayuId ?? v.authpayuid)) : undefined;
      if (!mandate) return { status: 0, message: 'Mandate not found' };
      if (mandateState(engine, mandate) === 'revoked') return { status: 0, message: 'Mandate is already revoked' };
      revokeMandate(engine, mandate);
      return { status: 1, message: 'Mandate revoked successfully', authpayuid: mihpayid(engine, mandate) };
    }
    case 'create_invoice': {
      const v = json(var1);
      if (!v) return { status: 0, msg: 'var1 must be JSON' };
      const txnid = str(v.txnid);
      const amount = rupeesToPaise(str(v.amount));
      if (!/^[\w-]{1,25}$/.test(txnid) || amount === null || amount < 100) return { status: 0, msg: 'Invalid txnid or amount' };
      if (engine.findOrderByReference('payu', txnid)) return { status: 0, msg: 'Duplicate transaction id' };
      const days = Number(str(v.validation_period) || '30');
      if (!Number.isInteger(days) || days < 1 || days > 365) return { status: 0, msg: 'validation_period must be 1-365 days' };
      const link = createLink(engine, 'payu', { reference: txnid, amount, expireAt: engine.now() + days * 86_400, meta: { key: ctx.key, productinfo: str(v.productinfo), firstname: str(v.firstname), email: str(v.email), phone: str(v.phone) } });
      return { 'Transaction Id': txnid, 'Email Id': str(v.email), Phone: str(v.phone), Status: 'Success', URL: `${ctx.publicUrl()}${LINK_PATH}/${link.id}` };
    }
    case 'expire_invoice': {
      const link = findLink(engine, 'payu', var1);
      if (!link) return { status: 0, msg: 'Invoice not found' };
      if (linkState(engine, link) !== 'active') return { status: 0, msg: 'Only active, unpaid invoices can be expired' };
      cancelLink(engine, link);
      return { status: 1, msg: 'Invoice expired successfully', txnid: var1 };
    }
    default:
      return null;
  }
}
