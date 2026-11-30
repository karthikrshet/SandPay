// Cashfree Subscriptions (UPI AutoPay, card and eNACH mandates) under /pg/subscriptions,
// modelled on API version 2025-01-01. SandPay supports inline plan_details only.
//   POST /pg/subscriptions                               → INITIALIZED, with a session id
//   GET  /pg/subscriptions/:subscription_id
//   POST /pg/subscriptions/pay                           → charge an ACTIVE subscription
//   GET  /pg/subscriptions/:subscription_id/payments/:payment_id
//   POST /pg/subscriptions/:subscription_id/manage       → CANCEL | PAUSE | ACTIVATE
// The customer authorises at subscription_session_id's page (sandpay_authorization_url).
import { randomBytes } from 'node:crypto';
import type { Engine, Order } from '@sandpay/core';
import { createMandate, debitPayment, executeDebit, findDebit, findMandate, isSafeRedirectUrl, mandateAuthorization, mandateState, MANDATE_FREQUENCIES, numericId, pauseMandate, resumeMandate, revokeMandate, rupeesToPaise, type MandateFrequency, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { conflict, invalid, notFound } from './errors.ts';
import { istTime } from './format.ts';

export const MANDATE_PATH = '/_sandpay/mandate/cashfree';

const STATUS = { pending: 'INITIALIZED', active: 'ACTIVE', failed: 'BANK_APPROVAL_PENDING', paused: 'ON_HOLD', revoked: 'CANCELLED', expired: 'EXPIRED' } as const;
const INTERVALS: Record<string, MandateFrequency> = { DAY: 'DAILY', WEEK: 'WEEKLY', MONTH: 'MONTHLY', YEAR: 'YEARLY' };

const rupees = (paise: number) => Math.round(paise) / 100;
const parseRupees = (value: unknown): number | null => (typeof value === 'number' ? rupeesToPaise(value.toFixed(2)) : typeof value === 'string' ? rupeesToPaise(value) : null);

export const findBySubscriptionSession = (engine: Engine, session: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'cashfree' && o.meta?.kind === 'mandate' && o.meta.session === session);

export function serializeSubscription(engine: Engine, mandate: Order, publicUrl: string) {
  const state = mandateState(engine, mandate);
  const auth = mandateAuthorization(engine, mandate);
  const plan = JSON.parse(mandate.meta?.plan ?? '{}') as Record<string, unknown>;
  return {
    cf_subscription_id: numericId(`sub_${mandate.id}`),
    subscription_id: mandate.receipt,
    subscription_session_id: mandate.meta?.session,
    sandpay_authorization_url: `${publicUrl}${MANDATE_PATH}/${mandate.meta?.session ?? ''}`,
    subscription_status: state === 'failed' && auth?.status === 'failed' ? 'LINK_EXPIRED' : STATUS[state],
    subscription_expiry_time: istTime(Number(mandate.meta?.endAt ?? 0)),
    subscription_first_charge_time: mandate.meta?.firstCharge ?? null,
    customer_details: JSON.parse(mandate.meta?.customer ?? '{}') as unknown,
    plan_details: { ...plan, plan_max_amount: rupees(Number(mandate.meta?.maxAmount ?? 0)), plan_type: mandate.meta?.amountType === 'FIXED' ? 'PERIODIC' : 'ON_DEMAND' },
    authorization_details: {
      authorization_amount: rupees(mandate.amount),
      authorization_status: auth ? (auth.captured ? 'ACTIVE' : auth.status === 'failed' ? 'FAILED' : 'PENDING') : 'INITIALIZED',
      payment_method: auth ? auth.method : null,
      ...(auth?.vpa && { payment_group: 'upi', upi_id: auth.vpa }),
    },
    subscription_meta: { return_url: mandate.meta?.returnUrl ?? null },
    subscription_tags: null,
  };
}

export function serializeSubscriptionPayment(engine: Engine, mandate: Order, debit: Order) {
  const payment = debitPayment(engine, debit);
  const status = !payment ? 'INITIALIZED' : payment.captured ? 'SUCCESS' : payment.status === 'failed' ? 'FAILED' : 'PENDING';
  return {
    cf_payment_id: payment ? numericId(payment.id) : null,
    cf_subscription_id: numericId(`sub_${mandate.id}`),
    subscription_id: mandate.receipt,
    payment_id: debit.receipt,
    payment_amount: rupees(debit.amount),
    payment_type: 'CHARGE',
    payment_status: status,
    failure_details: payment?.status === 'failed' ? { failure_reason: payment.error?.description ?? 'Payment failed' } : null,
    payment_initiated_date: istTime(debit.createdAt),
    payment_remarks: debit.meta?.remarks ?? null,
  };
}

export interface SubscriptionRouteOptions {
  engine: Engine;
  publicUrl: () => string;
  random: { next(): number };
  odds?: () => OutcomeOdds | null;
}

type Body = Record<string, unknown>;
const record = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

export function cashfreeSubscriptionRoutes(app: FastifyInstance, options: SubscriptionRouteOptions): void {
  const { engine } = options;
  const subscriptionOr404 = (id: string) => {
    const mandate = findMandate(engine, 'cashfree', id);
    if (!mandate) throw notFound('subscription');
    return mandate;
  };
  const view = (mandate: Order) => serializeSubscription(engine, mandate, options.publicUrl());

  app.post('/subscriptions', (request) => {
    const b = record(request.body);
    const id = text(b.subscription_id);
    if (!id || !/^[\w-]{1,250}$/.test(id)) throw invalid('subscription_id is missing in the request');
    if (findMandate(engine, 'cashfree', id) || engine.findOrderByReference('cashfree', id)) throw conflict('subscription with same subscription_id already exists');
    const customer = record(b.customer_details);
    if (!text(customer.customer_phone) && !text(customer.customer_email)) throw invalid('customer_details.customer_phone or customer_email is required');
    const plan = record(b.plan_details);
    if (text(plan.plan_id)) throw invalid('SandPay supports inline plan_details; plan_id references are not emulated');
    const type = text(plan.plan_type) ?? 'ON_DEMAND';
    if (type !== 'ON_DEMAND' && type !== 'PERIODIC') throw invalid('plan_details.plan_type must be ON_DEMAND or PERIODIC');
    const maxAmount = parseRupees(plan.plan_max_amount ?? plan.plan_amount);
    if (maxAmount === null || maxAmount < 100) throw invalid('plan_details.plan_max_amount must be at least 1');
    const frequency = INTERVALS[text(plan.plan_interval_type) ?? ''] ?? 'ASPRESENTED';
    if (!MANDATE_FREQUENCIES.includes(frequency)) throw invalid('plan_details.plan_interval_type is invalid');
    const meta = record(b.subscription_meta);
    const returnUrl = text(meta.return_url);
    if (returnUrl && !isSafeRedirectUrl(returnUrl)) throw invalid('subscription_meta.return_url must be http(s)');
    const expiry = text(b.subscription_expiry_time) ? Math.floor(Date.parse(text(b.subscription_expiry_time) ?? '') / 1000) : undefined;
    if (expiry !== undefined && !(expiry > engine.now())) throw invalid('subscription_expiry_time must be a future ISO time');
    const authAmount = parseRupees(record(b.authorization_details).authorization_amount ?? 1);
    const mandate = createMandate(engine, 'cashfree', {
      reference: id,
      maxAmount,
      amountType: type === 'PERIODIC' ? 'FIXED' : 'VARIABLE',
      frequency,
      ...(expiry !== undefined && { endAt: expiry }),
      authAmount: authAmount !== null && authAmount >= 100 ? authAmount : 100,
      meta: {
        session: `sub_session_${randomBytes(18).toString('base64url')}`,
        customer: JSON.stringify(customer),
        plan: JSON.stringify({ plan_name: text(plan.plan_name) ?? 'SandPay plan', plan_type: type, plan_currency: 'INR', plan_interval_type: text(plan.plan_interval_type) ?? null, plan_intervals: plan.plan_intervals ?? null, plan_max_cycles: plan.plan_max_cycles ?? null }),
        ...(returnUrl && { returnUrl }),
        ...(text(b.subscription_first_charge_time) && { firstCharge: text(b.subscription_first_charge_time) }),
      },
    });
    return view(mandate);
  });

  app.post('/subscriptions/pay', (request) => {
    const b = record(request.body);
    const mandate = subscriptionOr404(text(b.subscription_id) ?? '');
    const paymentId = text(b.payment_id);
    if (!paymentId) throw invalid('payment_id is missing in the request');
    if (text(b.payment_type) && b.payment_type !== 'CHARGE') throw invalid('payment_type must be CHARGE');
    const amount = parseRupees(b.payment_amount);
    if (amount === null) throw invalid('payment_amount is invalid');
    const result = executeDebit(engine, mandate, { reference: paymentId, amount, odds: options.odds?.() ?? null, random: options.random, ...(text(b.payment_remarks) && { meta: { remarks: text(b.payment_remarks) ?? '' } }) });
    if (!result.ok) throw result.code === 'duplicate' ? conflict('payment with same payment_id already exists') : invalid(result.code === 'not_active' ? `subscription is not ACTIVE (${view(mandate).subscription_status})` : result.message);
    return serializeSubscriptionPayment(engine, mandate, result.debit);
  });

  app.get<{ Params: { id: string } }>('/subscriptions/:id', (request) => view(subscriptionOr404(request.params.id)));

  app.get<{ Params: { id: string; paymentId: string } }>('/subscriptions/:id/payments/:paymentId', (request) => {
    const mandate = subscriptionOr404(request.params.id);
    const debit = findDebit(engine, 'cashfree', request.params.paymentId);
    if (debit?.meta?.mandate !== mandate.id) throw notFound('payment');
    return serializeSubscriptionPayment(engine, mandate, debit);
  });

  app.post<{ Params: { id: string } }>('/subscriptions/:id/manage', (request) => {
    const mandate = subscriptionOr404(request.params.id);
    const action = text(record(request.body).action);
    const state = mandateState(engine, mandate);
    switch (action) {
      case 'CANCEL':
        if (state === 'revoked') throw invalid('subscription is already CANCELLED');
        return view(revokeMandate(engine, mandate));
      case 'PAUSE':
        if (state !== 'active') throw invalid('only ACTIVE subscriptions can be paused');
        return view(pauseMandate(engine, mandate));
      case 'ACTIVATE':
        if (state !== 'paused') throw invalid('only ON_HOLD subscriptions can be activated');
        return view(resumeMandate(engine, mandate));
      default:
        throw invalid('action must be CANCEL, PAUSE or ACTIVATE');
    }
  });
}
