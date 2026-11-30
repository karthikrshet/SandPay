// PhonePe Autopay (UPI mandates), modelled on the PG v2 subscription APIs:
//   POST /subscriptions/v2/setup                                   → redirectUrl to authorise
//   GET  /subscriptions/v2/:merchantSubscriptionId/status
//   POST /subscriptions/v2/notify                                  → pre-debit notification
//   POST /subscriptions/v2/redeem                                  → debit, ≥ 24 h after notify
//   GET  /subscriptions/v2/order/:merchantOrderId/status           → setup or redemption order
//   POST /subscriptions/v2/:merchantSubscriptionId/cancel
// NPCI requires a pre-debit notice 24 hours before each debit; SandPay enforces the wait,
// so use time travel (sandpay time advance 1d) in tests.
import type { Engine, Order } from '@sandpay/core';
import { attemptDebit, createDebit, createMandate, debitPayment, findMandate, isSafeRedirectUrl, mandateAuthorization, mandateState, revokeMandate, type MandateFrequency, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, orderNotFound, PhonePeError } from './errors.ts';
import { toOrderId, toTransactionId } from './ids.ts';

export const MANDATE_PATH = '/_sandpay/mandate/phonepe';
export const NOTICE_SECONDS = 86_400;

const FREQUENCIES: Record<string, MandateFrequency> = { DAILY: 'DAILY', WEEKLY: 'WEEKLY', FORTNIGHTLY: 'FORTNIGHTLY', MONTHLY: 'MONTHLY', BIMONTHLY: 'BIMONTHLY', QUARTERLY: 'QUARTERLY', HALFYEARLY: 'HALFYEARLY', YEARLY: 'YEARLY', ONDEMAND: 'ASPRESENTED' };
const STATE = { pending: 'PENDING', active: 'ACTIVE', failed: 'FAILED', paused: 'PAUSED', revoked: 'CANCELLED', expired: 'EXPIRED' } as const;

const setupRequest = z.object({
  merchantOrderId: z.string().regex(/^[\w-]{1,63}$/),
  amount: z.number().int().min(100),
  expireAt: z.number().int().optional(),
  paymentFlow: z.object({
    type: z.literal('SUBSCRIPTION_SETUP'),
    merchantSubscriptionId: z.string().regex(/^[\w-]{1,63}$/),
    authWorkflowType: z.enum(['TRANSACTION', 'PENNY_DROP']).default('TRANSACTION'),
    amountType: z.enum(['FIXED', 'VARIABLE']),
    maxAmount: z.number().int().min(100),
    frequency: z.string().transform((f) => f.toUpperCase().replace(/_/g, '')),
    expireAt: z.number().int().optional(),
    merchantUrls: z.object({ redirectUrl: z.string().optional() }).optional(),
  }),
});
const notifyRequest = z.object({
  merchantOrderId: z.string().regex(/^[\w-]{1,63}$/),
  amount: z.number().int().min(100),
  paymentFlow: z.object({ type: z.literal('SUBSCRIPTION_REDEMPTION'), merchantSubscriptionId: z.string(), redemptionRetryStrategy: z.string().optional(), autoDebit: z.boolean().optional() }),
});

const issue = (error: z.ZodError) => error.issues[0] ? `${error.issues[0].path.join('.')}: ${error.issues[0].message}` : 'Invalid request';
export const subscriptionId = (mandate: Order): string => toOrderId(mandate.id).replace(/^OMO/, 'OMS');

export function serializeSubscription(engine: Engine, mandate: Order) {
  const state = mandateState(engine, mandate);
  return {
    merchantSubscriptionId: mandate.receipt,
    subscriptionId: subscriptionId(mandate),
    state: STATE[state],
    authWorkflowType: mandate.meta?.authWorkflowType ?? 'TRANSACTION',
    amountType: mandate.meta?.amountType,
    maxAmount: Number(mandate.meta?.maxAmount ?? 0),
    frequency: mandate.meta?.phonepeFrequency ?? 'ON_DEMAND',
    expireAt: Number(mandate.meta?.endAt ?? 0) * 1000,
    ...(state === 'revoked' && { cancelledBy: mandate.meta?.revokedBy === 'customer' ? 'USER' : 'MERCHANT' }),
  };
}

/** Order status for a setup (mandate) or redemption (debit) order. */
export function serializeSubscriptionOrder(engine: Engine, order: Order, nowMs: number) {
  const isSetup = order.meta?.kind === 'mandate';
  const payment = isSetup ? mandateAuthorization(engine, order) : debitPayment(engine, order);
  const notified = !isSetup && !payment;
  const state = notified ? 'NOTIFIED' : !payment || payment.status === 'created' || payment.status === 'authorized' ? 'PENDING' : payment.captured ? 'COMPLETED' : 'FAILED';
  return {
    orderId: toOrderId(order.id),
    state,
    amount: order.amount,
    expireAt: Number(order.meta?.expireAtMs ?? nowMs + 1_800_000),
    paymentFlow: isSetup ? { type: 'SUBSCRIPTION_SETUP', merchantSubscriptionId: order.receipt, subscriptionId: subscriptionId(order), authWorkflowType: order.meta?.authWorkflowType, amountType: order.meta?.amountType, maxAmount: Number(order.meta?.maxAmount ?? 0), frequency: order.meta?.phonepeFrequency } : { type: 'SUBSCRIPTION_REDEMPTION', merchantSubscriptionId: engine.findOrder(order.meta?.mandate ?? '')?.receipt ?? null, redemptionRetryStrategy: 'STANDARD', autoDebit: order.meta?.autoDebit === '1', validAfter: Number(order.meta?.validAfter ?? 0) * 1000 },
    paymentDetails: payment ? [{ transactionId: toTransactionId(payment.id), paymentMode: payment.upiFlow === 'collect' ? 'UPI_COLLECT' : 'UPI_INTENT', timestamp: payment.createdAt * 1000, amount: payment.amount, state: payment.captured ? 'COMPLETED' : payment.status === 'failed' ? 'FAILED' : 'PENDING', ...(payment.status === 'failed' && { errorCode: 'INSUFFICIENT_FUNDS', detailedErrorCode: 'ZM' }) }] : [],
  };
}

export const findSetupOrder = (engine: Engine, merchantOrderId: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'phonepe' && ((o.meta?.kind === 'mandate' && o.meta.setupOrderId === merchantOrderId) || (o.meta?.kind === 'mandate_debit' && o.receipt === merchantOrderId)));

export function phonepeSubscriptionRoutes(scope: FastifyInstance, options: { engine: Engine; publicUrl: () => string; random: { next(): number }; odds?: () => OutcomeOdds | null }): void {
  const { engine } = options;
  const mandateOr404 = (id: string) => {
    const mandate = findMandate(engine, 'phonepe', id);
    if (!mandate) throw new PhonePeError(404, 'SUBSCRIPTION_NOT_FOUND', 'No subscription exists for this merchantSubscriptionId');
    return mandate;
  };

  scope.post('/subscriptions/v2/setup', (request) => {
    const parsed = setupRequest.safeParse(request.body);
    if (!parsed.success) throw badRequest(issue(parsed.error));
    const { merchantOrderId, amount, paymentFlow: flow } = parsed.data;
    const frequency = FREQUENCIES[flow.frequency];
    if (!frequency) throw badRequest('paymentFlow.frequency is invalid');
    if (findMandate(engine, 'phonepe', flow.merchantSubscriptionId)) throw badRequest('merchantSubscriptionId already exists');
    if (findSetupOrder(engine, merchantOrderId) || engine.findOrderByReference('phonepe', merchantOrderId)) throw badRequest('merchantOrderId already exists');
    if (flow.amountType === 'FIXED' && amount !== flow.maxAmount && flow.authWorkflowType === 'TRANSACTION' && amount > flow.maxAmount) throw badRequest('amount cannot exceed maxAmount');
    const redirectUrl = flow.merchantUrls?.redirectUrl;
    if (redirectUrl && !isSafeRedirectUrl(redirectUrl)) throw badRequest('paymentFlow.merchantUrls.redirectUrl must be http(s)');
    const mandate = createMandate(engine, 'phonepe', {
      reference: flow.merchantSubscriptionId,
      maxAmount: flow.maxAmount,
      amountType: flow.amountType,
      frequency,
      ...(flow.expireAt !== undefined && { endAt: Math.floor(flow.expireAt / 1000) }),
      authAmount: flow.authWorkflowType === 'PENNY_DROP' ? 100 : amount,
      meta: { setupOrderId: merchantOrderId, authWorkflowType: flow.authWorkflowType, phonepeFrequency: flow.frequency === 'ONDEMAND' ? 'ON_DEMAND' : flow.frequency, ...(redirectUrl && { redirectUrl }) },
    });
    return { orderId: toOrderId(mandate.id), state: 'PENDING', redirectUrl: `${options.publicUrl()}${MANDATE_PATH}/${toOrderId(mandate.id)}` };
  });

  scope.get<{ Params: { id: string } }>('/subscriptions/v2/:id/status', (request) => serializeSubscription(engine, mandateOr404(request.params.id)));

  scope.post<{ Params: { id: string } }>('/subscriptions/v2/:id/cancel', (request, reply) => {
    const mandate = mandateOr404(request.params.id);
    if (mandateState(engine, mandate) === 'revoked') throw badRequest('Subscription is already cancelled');
    revokeMandate(engine, mandate);
    return reply.code(204).send();
  });

  scope.post('/subscriptions/v2/notify', (request) => {
    const parsed = notifyRequest.safeParse(request.body);
    if (!parsed.success) throw badRequest(issue(parsed.error));
    const { merchantOrderId, amount, paymentFlow } = parsed.data;
    const mandate = mandateOr404(paymentFlow.merchantSubscriptionId);
    if (findSetupOrder(engine, merchantOrderId)) throw badRequest('merchantOrderId already exists');
    const created = createDebit(engine, mandate, { reference: merchantOrderId, amount, meta: { validAfter: String(engine.now() + NOTICE_SECONDS), ...(paymentFlow.autoDebit && { autoDebit: '1' }) } });
    if (!created.ok) throw badRequest(created.code === 'not_active' ? `Subscription is ${serializeSubscription(engine, mandate).state}` : created.message);
    return { orderId: toOrderId(created.debit.id), state: 'NOTIFIED', expireAt: (engine.now() + 2 * NOTICE_SECONDS) * 1000 };
  });

  scope.post('/subscriptions/v2/redeem', (request) => {
    const merchantOrderId = (request.body as { merchantOrderId?: unknown } | undefined)?.merchantOrderId;
    const debit = typeof merchantOrderId === 'string' ? findSetupOrder(engine, merchantOrderId) : undefined;
    if (debit?.meta?.kind !== 'mandate_debit') throw orderNotFound();
    if (debitPayment(engine, debit)) throw badRequest('This redemption was already executed');
    const validAfter = Number(debit.meta.validAfter ?? 0);
    if (engine.now() < validAfter) throw new PhonePeError(400, 'REDEMPTION_NOT_ALLOWED', `Redemption is allowed 24 hours after notify (from ${new Date(validAfter * 1000).toISOString()}); use time travel in tests`);
    const mandate = engine.getOrder(debit.meta.mandate ?? '');
    if (mandateState(engine, mandate) !== 'active') throw badRequest(`Subscription is ${serializeSubscription(engine, mandate).state}`);
    const payment = attemptDebit(engine, debit, { odds: options.odds?.() ?? null, random: options.random });
    return { transactionId: toTransactionId(payment.id), state: payment.captured ? 'COMPLETED' : payment.status === 'failed' ? 'FAILED' : 'PENDING' };
  });

  scope.get<{ Params: { merchantOrderId: string } }>('/subscriptions/v2/order/:merchantOrderId/status', (request) => {
    const order = findSetupOrder(engine, request.params.merchantOrderId);
    if (!order) throw orderNotFound();
    return serializeSubscriptionOrder(engine, order, engine.clock.now());
  });
}
