// Stripe's v1 API (the parts a checkout integration uses). Served twice:
//   /stripe/v1/...  — for clients that accept a base URL with a path (stripe-python api_base, curl)
//   /v1/...         — for clients that only change the host (stripe-node host/port). These
//                     share paths like /v1/refunds with Razorpay, so they only match requests
//                     carrying a Stripe secret key (an sk_test_ Bearer or Basic credential).
// Routes: payment_intents (create, retrieve, confirm, cancel), checkout/sessions (create,
// retrieve, expire), refunds (create, retrieve). Idempotency-Key replays the first response.
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { list, metadataOf, nestForm, obj, str, type StripeParams } from './form.ts';
import { chargeId, paymentIntentId, refundId, serializeIntent, serializeRefund, serializeSession, sessionId } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/stripe';
export const STRIPE_PREFIX = '/stripe/v1';
export const CONSTRAINT = 'sandpayApi';

export interface StripeRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

/** The secret key in a Stripe-style Authorization header, if any. */
export function stripeKeyOf(authorization: string | undefined): string | null {
  if (!authorization) return null;
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1];
  if (bearer) return /^(sk|rk)_/.test(bearer) ? bearer : null;
  const basic = /^Basic\s+(\S+)$/i.exec(authorization)?.[1];
  if (!basic) return null;
  const user = Buffer.from(basic, 'base64').toString('utf8').split(':')[0] ?? '';
  return /^(sk|rk)_/.test(user) ? user : null;
}

export const findStripeOrder = (engine: Engine, id: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'stripe' && (paymentIntentId(o) === id || sessionId(o) === id));

class StripeError extends Error {
  readonly status: number;
  readonly type: string;
  readonly code: string;
  readonly param: string | undefined;
  constructor(status: number, type: string, code: string, message: string, param?: string) {
    super(message);
    this.status = status;
    this.type = type;
    this.code = code;
    this.param = param;
  }
}
const missing = (param: string) => new StripeError(400, 'invalid_request_error', 'parameter_missing', `Missing required param: ${param}.`, param);
const invalid = (param: string, message: string) => new StripeError(400, 'invalid_request_error', 'parameter_invalid', message, param);
const notFound = (kind: string, id: string, param = 'id') => new StripeError(404, 'invalid_request_error', 'resource_missing', `No such ${kind}: '${id}'`, param);

const positiveInt = (v: string | undefined, param: string, min = 1): number => {
  if (v === undefined) throw missing(param);
  const n = Number(v);
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(n)) throw new StripeError(400, 'invalid_request_error', 'parameter_invalid_integer', `Invalid integer: ${v}`, param);
  if (n < min) throw new StripeError(400, 'invalid_request_error', 'amount_too_small', `Amount must be at least ${String(min)}`, param);
  return n;
};
const currencyOf = (v: string | undefined): string => {
  if (!v) throw missing('currency');
  if (!/^[a-z]{3}$/i.test(v)) throw invalid('currency', `Invalid currency: ${v}.`);
  return v.toUpperCase();
};
const metaOf = (p: StripeParams) => {
  const m = metadataOf(p.metadata);
  if (typeof m === 'string') throw invalid('metadata', m);
  return m;
};
const methodTypes = (p: StripeParams): string => {
  const types = list(p.payment_method_types).filter((t): t is string => typeof t === 'string');
  return types.length > 0 ? types.join(',') : 'card';
};

export async function stripeRoutes(app: FastifyInstance, options: StripeRouteOptions): Promise<void> {
  const { engine } = options;
  const idempotent = new Map<string, { status: number; body: unknown }>();
  const payUrl = (id: string) => `${options.publicUrl()}${PAY_PATH}/${id}`;
  const now = () => Math.floor(engine.clock.now() / 1000);
  const paymentsOf = (order: Order) => engine.listPayments({ orderId: order.id });
  const intent = (order: Order) => serializeIntent(order, paymentsOf(order), payUrl(paymentIntentId(order)));
  const session = (order: Order) => serializeSession(order, paymentsOf(order), payUrl(sessionId(order)), now());
  const orderOr404 = (id: string, kind: 'payment_intent' | 'checkout.session') => {
    const order = findStripeOrder(engine, id);
    if (!order || (kind === 'checkout.session') !== (order.meta?.kind === 'session') || !(kind === 'payment_intent' ? id === paymentIntentId(order) : id === sessionId(order))) throw notFound(kind, id);
    return order;
  };

  if (!app.hasConstraintStrategy(CONSTRAINT)) {
    app.addConstraintStrategy({
      name: CONSTRAINT,
      storage() {
        const handlers = new Map<unknown, unknown>();
        return {
          get: (key: unknown) => (handlers.get(key) ?? null) as never,
          set: (key: unknown, value: unknown) => {
            handlers.set(key, value);
          },
        };
      },
      deriveConstraint: (request: { headers: Record<string, string | string[] | undefined> }) => (stripeKeyOf(typeof request.headers.authorization === 'string' ? request.headers.authorization : undefined) ? 'stripe' : 'other'),
      mustMatchWhenDerived: false,
    });
  }

  const api = async (scope: FastifyInstance, constrained: boolean) => {
    await scope.register(formbody, { bodyLimit: 65_536 });
    const constraints = constrained ? { [CONSTRAINT]: 'stripe' } : undefined;
    scope.addHook('onRequest', (request, reply, next) => {
      const key = stripeKeyOf(request.headers.authorization);
      const fail = (message: string) => void reply.code(401).send({ error: { type: 'invalid_request_error', message } });
      if (!key) return fail('You did not provide an API key. Use Authorization: Bearer sk_test_...');
      if (/^(sk|rk)_live_/.test(key)) return fail('SandPay never accepts live keys. Use an sk_test_ key.');
      if (!options.credentials.some((c) => safeEqual(c.id, key))) return fail(`Invalid API Key provided: ${key.slice(0, 12)}…`);
      reply.header('request-id', `req_${engine.clock.now().toString(36)}`).header('stripe-version', '2024-06-20');
      next();
    });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ error: { type: 'api_error', code: kind === 'rate_limit' ? 'rate_limit' : undefined, message: kind === 'rate_limit' ? 'Too many requests hit the API too quickly.' : 'An error occurred with our connection to Stripe.' } }) });

    const route = (method: 'GET' | 'POST', url: string, handler: (params: StripeParams, ids: Record<string, string>) => unknown) =>
      scope.route({
        method,
        url,
        ...(constraints && { constraints }),
        handler: (request: FastifyRequest, reply: FastifyReply) => {
          const idemKey = method === 'POST' ? request.headers['idempotency-key'] : undefined;
          const cacheKey = typeof idemKey === 'string' ? `${request.url}|${idemKey}` : null;
          const cached = cacheKey ? idempotent.get(cacheKey) : undefined;
          if (cached) return reply.code(cached.status).header('idempotent-replayed', 'true').send(cached.body);
          let status = 200;
          let body: unknown;
          try {
            const flat = (method === 'POST' ? request.body : request.query) as Record<string, string | string[] | undefined> | undefined;
            body = handler(nestForm(flat ?? {}), request.params as Record<string, string>);
          } catch (error) {
            if (!(error instanceof StripeError)) throw error;
            status = error.status;
            body = { error: { type: error.type, code: error.code, message: error.message, ...(error.param && { param: error.param }) } };
          }
          if (cacheKey && status < 500) idempotent.set(cacheKey, { status, body });
          return reply.code(status).send(body);
        },
      });

    route('POST', '/payment_intents', (p) => {
      const amount = positiveInt(str(p.amount), 'amount', 50);
      const currency = currencyOf(str(p.currency));
      const metadata = metaOf(p);
      const returnUrl = str(p.return_url);
      const confirm = str(p.confirm) === 'true';
      if (returnUrl && !isSafeRedirectUrl(returnUrl)) throw invalid('return_url', 'return_url must be an http(s) URL');
      if (confirm && !returnUrl) throw missing('return_url');
      // metadata[order_id] doubles as the SandPay reference (dashboard search, compat suite).
      const order = engine.createOrder({
        amount,
        currency,
        ...(metadata.order_id && { receipt: metadata.order_id }),
        gateway: 'stripe',
        meta: { kind: 'intent', metadata: JSON.stringify(metadata), payment_method_types: methodTypes(p), ...(str(p.description) && { description: str(p.description) }), ...(str(p.receipt_email) && { email: str(p.receipt_email) }), ...(confirm && { confirmed: '1', return_url: returnUrl }) },
      });
      return intent(order);
    });

    route('GET', '/payment_intents/:id', (_p, { id = '' }) => intent(orderOr404(id, 'payment_intent')));

    route('POST', '/payment_intents/:id/confirm', (p, { id = '' }) => {
      const order = orderOr404(id, 'payment_intent');
      const status = intent(order).status;
      if (status === 'succeeded' || status === 'canceled' || status === 'processing') throw new StripeError(400, 'invalid_request_error', 'payment_intent_unexpected_state', `You cannot confirm this PaymentIntent because it has a status of ${status}.`);
      const returnUrl = str(p.return_url) ?? order.meta?.return_url;
      if (!returnUrl) throw missing('return_url');
      if (!isSafeRedirectUrl(returnUrl)) throw invalid('return_url', 'return_url must be an http(s) URL');
      return intent(engine.updateOrderMeta(order.id, { confirmed: '1', return_url: returnUrl }));
    });

    route('POST', '/payment_intents/:id/cancel', (p, { id = '' }) => {
      const order = orderOr404(id, 'payment_intent');
      const status = intent(order).status;
      if (status === 'succeeded' || status === 'canceled') throw new StripeError(400, 'invalid_request_error', 'payment_intent_unexpected_state', `You cannot cancel this PaymentIntent because it has a status of ${status}.`);
      return intent(engine.updateOrderMeta(order.id, { canceled: String(now()), cancellation_reason: str(p.cancellation_reason) ?? 'requested_by_customer' }));
    });

    route('POST', '/checkout/sessions', (p) => {
      if (str(p.mode) !== 'payment') throw invalid('mode', 'SandPay supports mode=payment Checkout Sessions.');
      const successUrl = str(p.success_url);
      if (!successUrl) throw missing('success_url');
      const cancelUrl = str(p.cancel_url);
      if (!isSafeRedirectUrl(successUrl.replace('{CHECKOUT_SESSION_ID}', 'x')) || (cancelUrl && !isSafeRedirectUrl(cancelUrl))) throw invalid('success_url', 'URLs must be http(s)');
      const items = list(p.line_items).map(obj);
      if (items.length === 0) throw missing('line_items');
      let currency = '';
      let amount = 0;
      items.forEach((item, i) => {
        if (item.price) throw invalid(`line_items[${String(i)}][price]`, 'SandPay supports line_items[].price_data; Price objects are not emulated.');
        const price = obj(item.price_data);
        const c = currencyOf(str(price.currency));
        if (currency && c !== currency) throw invalid(`line_items[${String(i)}][price_data][currency]`, 'All line items must use the same currency.');
        currency = c;
        amount += positiveInt(str(price.unit_amount), `line_items[${String(i)}][price_data][unit_amount]`, 0) * positiveInt(str(item.quantity) ?? '1', `line_items[${String(i)}][quantity]`);
      });
      if (amount < 50) throw new StripeError(400, 'invalid_request_error', 'amount_too_small', 'The Checkout Session total must be at least 50.');
      const ref = str(p.client_reference_id);
      const order = engine.createOrder({
        amount,
        currency,
        ...(ref && { receipt: ref }),
        gateway: 'stripe',
        meta: { kind: 'session', confirmed: '1', success_url: successUrl, metadata: JSON.stringify(metaOf(p)), payment_method_types: methodTypes(p), ...(cancelUrl && { cancel_url: cancelUrl }), ...(ref && { client_reference_id: ref }), ...(str(p.customer_email) && { email: str(p.customer_email) }) },
      });
      return session(order);
    });

    route('GET', '/checkout/sessions/:id', (_p, { id = '' }) => session(orderOr404(id, 'checkout.session')));

    route('POST', '/checkout/sessions/:id/expire', (_p, { id = '' }) => {
      const order = orderOr404(id, 'checkout.session');
      if (session(order).status !== 'open') throw new StripeError(400, 'invalid_request_error', 'checkout_session_unexpected_state', 'Only open Checkout Sessions can be expired.');
      return session(engine.updateOrderMeta(order.id, { canceled: String(now()) }));
    });

    route('POST', '/refunds', (p) => {
      const piId = str(p.payment_intent);
      const chId = str(p.charge);
      if (!piId && !chId) throw missing('payment_intent');
      const payment = piId
        ? (() => {
            const order = findStripeOrder(engine, piId);
            if (!order || paymentIntentId(order) !== piId) throw notFound('payment_intent', piId, 'payment_intent');
            return paymentsOf(order).find((x) => x.captured);
          })()
        : engine.listPayments().find((x) => x.gateway === 'stripe' && chargeId(x) === chId);
      const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!payment?.captured || !order) throw new StripeError(400, 'invalid_request_error', 'charge_not_refundable', 'This PaymentIntent does not have a successful charge to refund.', piId ? 'payment_intent' : 'charge');
      const amount = str(p.amount) === undefined ? undefined : positiveInt(str(p.amount), 'amount');
      const reason = str(p.reason);
      if (reason && !['duplicate', 'fraudulent', 'requested_by_customer'].includes(reason)) throw invalid('reason', 'reason must be duplicate, fraudulent or requested_by_customer');
      if (amount !== undefined && amount > payment.amount - payment.amountRefunded) throw new StripeError(400, 'invalid_request_error', 'amount_too_large', `Refund amount (${String(amount)}) is greater than unrefunded amount on charge (${String(payment.amount - payment.amountRefunded)})`, 'amount');
      const notes = { ...metaOf(p), ...(reason && { reason }) };
      const refund = engine.createRefund(payment.id, { ...(amount !== undefined && { amount }), ...(Object.keys(notes).length > 0 && { notes }) });
      return serializeRefund(refund, order, payment);
    });

    route('GET', '/refunds/:id', (_p, { id = '' }) => {
      const refund = engine.listRefunds().find((r) => refundId(r) === id);
      const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
      const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!refund || !payment || order?.gateway !== 'stripe') throw notFound('refund', id);
      return serializeRefund(refund, order, payment);
    });
  };

  await app.register(async (scope) => api(scope, false), { prefix: STRIPE_PREFIX });
  await app.register(async (scope) => api(scope, true), { prefix: '/v1' });
}
