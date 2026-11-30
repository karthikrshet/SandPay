// PayPal REST APIs on the sandbox paths (served at the root, as api-m.sandbox.paypal.com
// does, and again under /paypal):
//   POST /v1/oauth2/token                              → Bearer access token
//   POST /v2/checkout/orders                           → order with approve / payer-action link
//   GET  /v2/checkout/orders/:id
//   POST /v2/checkout/orders/:id/capture
//   GET  /v2/payments/captures/:id
//   POST /v2/payments/captures/:id/refund
//   GET  /v2/payments/refunds/:id
//   POST /v1/notifications/verify-webhook-signature
// PayPal-Request-Id makes POSTs idempotent.
import { randomBytes } from 'node:crypto';
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { captureId, paypalId, paypalOrderId, refundId } from './ids.ts';
import { orderStatus, serializeCapture, serializeOrder, serializeRefund } from './serializers.ts';
import { verifyTransmission } from './signature.ts';

export const PAY_PATH = '/_sandpay/pay/paypal';
const TOKEN_TTL = 32_400;

export interface PaypalRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

export const findPaypalOrder = (engine: Engine, id: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'paypal' && paypalOrderId(o) === id);

class PaypalError extends Error {
  readonly status: number;
  readonly errorName: string;
  readonly issue: string;
  readonly field: string | undefined;
  readonly links: readonly { href: string; rel: string; method: string }[];
  constructor(status: number, name: string, issue: string, description: string, field?: string, links: readonly { href: string; rel: string; method: string }[] = []) {
    super(description);
    this.links = links;
    this.status = status;
    this.errorName = name;
    this.issue = issue;
    this.field = field;
  }
}
const invalid = (issue: string, description: string, field?: string) => new PaypalError(400, 'INVALID_REQUEST', issue, description, field);
const unprocessable = (issue: string, description: string) => new PaypalError(422, 'UNPROCESSABLE_ENTITY', issue, description);
const notFound = (description: string) => new PaypalError(404, 'RESOURCE_NOT_FOUND', 'INVALID_RESOURCE_ID', description);

interface Money { currency_code?: string; value?: string }
interface CreateOrderBody {
  intent?: string;
  purchase_units?: { reference_id?: string; amount?: Money; custom_id?: string; invoice_id?: string }[];
  payment_source?: { paypal?: { experience_context?: { return_url?: string; cancel_url?: string } } };
  application_context?: { return_url?: string; cancel_url?: string };
}

const amountOf = (m: Money | undefined, field: string): { amount: number; currency: string } => {
  if (!m?.currency_code || !/^[A-Z]{3}$/.test(m.currency_code)) throw invalid('MISSING_REQUIRED_PARAMETER', 'A required field / parameter is missing.', `${field}/currency_code`);
  const amount = rupeesToPaise(m.value);
  if (amount === null || amount <= 0) throw invalid('INVALID_PARAMETER_VALUE', 'The value of a field is invalid.', `${field}/value`);
  return { amount, currency: m.currency_code };
};

export async function paypalRoutes(app: FastifyInstance, options: PaypalRouteOptions): Promise<void> {
  const { engine } = options;
  const tokens = new Map<string, { expiresAt: number; clientId: string }>();
  const idempotent = new Map<string, { status: number; body: unknown }>();
  const base = () => options.publicUrl();
  const approveUrl = (order: Order) => `${base()}${PAY_PATH}/${paypalOrderId(order)}`;
  const paymentsOf = (order: Order) => engine.listPayments({ orderId: order.id });
  const orderBody = (order: Order) => serializeOrder(order, paymentsOf(order), base(), approveUrl(order));
  const captureOf = (id: string) => {
    const payment = engine.listPayments().find((p) => p.gateway === 'paypal' && captureId(p) === id);
    const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
    if (!payment || !order?.meta?.capture_requested) throw notFound(`Specified resource ID ${id} does not exist.`);
    return { payment, order };
  };

  const api = async (scope: FastifyInstance) => {
    await scope.register(formbody, { bodyLimit: 8_192 });

    scope.post<{ Body: { grant_type?: string } }>('/v1/oauth2/token', (request, reply) => {
      const [id = '', secret = ''] = Buffer.from(/^Basic\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? '', 'base64').toString('utf8').split(':');
      const credential = options.credentials.find((c) => c.id === id);
      if (!credential || !safeEqual(credential.secret, secret)) return reply.code(401).send({ error: 'invalid_client', error_description: 'Client Authentication failed' });
      if (request.body?.grant_type !== 'client_credentials') return reply.code(400).send({ error: 'unsupported_grant_type', error_description: 'Grant Type is NULL' });
      const token = `A21AA${randomBytes(30).toString('base64url')}`;
      tokens.set(token, { expiresAt: engine.now() + TOKEN_TTL, clientId: id });
      return reply.send({ scope: 'https://uri.paypal.com/services/payments/payment https://uri.paypal.com/services/payments/refund', access_token: token, token_type: 'Bearer', app_id: `APP-${paypalId(id, 17)}`, expires_in: TOKEN_TTL, nonce: `${new Date(engine.now() * 1000).toISOString()}${randomBytes(8).toString('hex')}` });
    });

    await scope.register((authed, _o, done) => {
      authed.addHook('onRequest', (request, reply, next) => {
        const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? '';
        const entry = tokens.get(token);
        if (entry && entry.expiresAt > engine.now()) {
          next();
          return;
        }
        void reply.code(401).send({ error: 'invalid_token', error_description: 'Token signature verification failed' });
      });
      installApiFaults(authed, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ name: kind === 'rate_limit' ? 'RATE_LIMIT_REACHED' : 'INTERNAL_SERVER_ERROR', message: kind === 'rate_limit' ? 'Too many requests. Blocked due to rate limiting.' : 'An internal server error has occurred.', debug_id: randomBytes(7).toString('hex') }) });

      const handle = <B>(method: 'GET' | 'POST', url: string, status: number, fn: (body: B, params: Record<string, string>, request: FastifyRequest) => unknown) =>
        authed.route({
          method,
          url,
          handler: (request: FastifyRequest, reply: FastifyReply) => {
            const requestId = method === 'POST' ? request.headers['paypal-request-id'] : undefined;
            const cacheKey = typeof requestId === 'string' ? `${request.url}|${requestId}` : null;
            const cached = cacheKey ? idempotent.get(cacheKey) : undefined;
            if (cached) return reply.code(cached.status).send(cached.body);
            let code = status;
            let body: unknown;
            try {
              body = fn((request.body ?? {}) as B, request.params as Record<string, string>, request);
            } catch (error) {
              if (!(error instanceof PaypalError)) throw error;
              code = error.status;
              body = { name: error.errorName, message: error.status === 404 ? 'The specified resource does not exist.' : error.status === 422 ? 'The requested action could not be performed, semantically incorrect, or failed business validation.' : 'Request is not well-formed, syntactically incorrect, or violates schema.', debug_id: randomBytes(7).toString('hex'), details: [{ ...(error.field && { field: error.field, location: 'body' }), issue: error.issue, description: error.message }], ...(error.links.length > 0 && { links: error.links }) };
            }
            if (cacheKey && code < 500) idempotent.set(cacheKey, { status: code, body });
            return reply.code(code).send(body);
          },
        });

      handle<CreateOrderBody>('POST', '/v2/checkout/orders', 201, (b) => {
        if (b.intent !== 'CAPTURE') throw b.intent === 'AUTHORIZE' ? unprocessable('UNSUPPORTED_INTENT', 'SandPay emulates intent CAPTURE; AUTHORIZE is not emulated.') : invalid('MISSING_REQUIRED_PARAMETER', 'intent is required.', '/intent');
        const units = b.purchase_units ?? [];
        if (units.length !== 1) throw invalid(units.length === 0 ? 'MISSING_REQUIRED_PARAMETER' : 'MULTIPLE_PURCHASE_UNITS_NOT_SUPPORTED', 'SandPay supports exactly one purchase unit.', '/purchase_units');
        const unit = units[0] ?? {};
        const { amount, currency } = amountOf(unit.amount, '/purchase_units/@reference_id=default/amount');
        const experience = b.payment_source?.paypal?.experience_context;
        const context = experience ?? b.application_context ?? {};
        for (const [field, url] of Object.entries({ return_url: context.return_url, cancel_url: context.cancel_url })) if (url && !isSafeRedirectUrl(url)) throw invalid('INVALID_PARAMETER_SYNTAX', `${field} must be an http(s) URL.`, `/application_context/${field}`);
        const order = engine.createOrder({
          amount,
          currency,
          autoCapture: true,
          gateway: 'paypal',
          ...(unit.reference_id && { receipt: unit.reference_id }),
          meta: { experience: experience ? 'payment_source' : 'application_context', ...(context.return_url && { return_url: context.return_url }), ...(context.cancel_url && { cancel_url: context.cancel_url }), ...(unit.custom_id && { custom_id: unit.custom_id }), ...(unit.invoice_id && { invoice_id: unit.invoice_id }) },
        });
        return orderBody(order);
      });

      handle('GET', '/v2/checkout/orders/:id', 200, (_b, { id = '' }) => {
        const order = findPaypalOrder(engine, id);
        if (!order) throw notFound(`Specified resource ID ${id} does not exist.`);
        return orderBody(order);
      });

      handle('POST', '/v2/checkout/orders/:id/capture', 201, (_b, { id = '' }) => {
        const order = findPaypalOrder(engine, id);
        if (!order) throw notFound(`Specified resource ID ${id} does not exist.`);
        const status = orderStatus(order, paymentsOf(order));
        if (status === 'COMPLETED') throw unprocessable('ORDER_ALREADY_CAPTURED', 'Order already captured. If intent is CAPTURE, only one capture per order is allowed.');
        if (status !== 'APPROVED') throw unprocessable('ORDER_NOT_APPROVED', 'Payer has not yet approved the Order for payment.');
        const payments = paymentsOf(order);
        const latest = payments.find((p) => p.captured) ?? payments[0];
        if (latest?.status === 'failed') {
          engine.updateOrderMeta(order.id, { declines: String(Number(order.meta?.declines ?? 0) + 1) });
          throw new PaypalError(422, 'UNPROCESSABLE_ENTITY', 'INSTRUMENT_DECLINED', 'The instrument presented was either declined by the processor or bank, or it cannot be used for this payment.', undefined, [{ href: approveUrl(order), rel: 'redirect', method: 'GET' }]);
        }
        return orderBody(engine.updateOrderMeta(order.id, { capture_requested: latest?.id ?? '1' }));
      });

      handle('GET', '/v2/payments/captures/:id', 200, (_b, { id = '' }) => {
        const { payment, order } = captureOf(id);
        return serializeCapture(order, payment, base());
      });

      handle<{ amount?: Money; invoice_id?: string; note_to_payer?: string }>('POST', '/v2/payments/captures/:id/refund', 201, (b, { id = '' }) => {
        const { payment, order } = captureOf(id);
        if (!payment.captured) throw unprocessable('CAPTURE_NOT_COMPLETED', 'The capture has not been completed and cannot be refunded.');
        const requested = b.amount ? amountOf(b.amount, '/amount') : undefined;
        if (requested && requested.currency !== order.currency) throw unprocessable('CURRENCY_MISMATCH', 'Refund must be in the same currency as the capture.');
        if (requested && requested.amount > payment.amount - payment.amountRefunded) throw unprocessable('REFUND_AMOUNT_EXCEEDED', 'The refund amount must be less than or equal to the capture amount that has not yet been refunded.');
        if (b.invoice_id && engine.findRefundByReference('paypal', b.invoice_id)) throw unprocessable('DUPLICATE_INVOICE_ID', 'Requested invoice number has been previously captured.');
        const refund = engine.createRefund(payment.id, { ...(requested && { amount: requested.amount }), ...(b.invoice_id && { receipt: b.invoice_id }), ...(b.note_to_payer && { notes: { note_to_payer: b.note_to_payer } }) });
        return serializeRefund(refund, order, payment, base());
      });

      handle('GET', '/v2/payments/refunds/:id', 200, (_b, { id = '' }) => {
        const refund = engine.listRefunds().find((r) => refundId(r) === id);
        const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
        const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
        if (!refund || !payment || order?.gateway !== 'paypal') throw notFound(`Specified resource ID ${id} does not exist.`);
        return serializeRefund(refund, order, payment, base());
      });

      handle<{ transmission_id?: string; transmission_time?: string; transmission_sig?: string; webhook_id?: string; webhook_event?: unknown }>('POST', '/v1/notifications/verify-webhook-signature', 200, (b, _p, request) => {
        const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? '';
        const credential = options.credentials.find((c) => c.id === tokens.get(token)?.clientId);
        const ok = !!credential && b.webhook_id === (credential.extra?.webhookId ?? '') && verifyTransmission({ transmissionId: b.transmission_id ?? '', time: b.transmission_time ?? '', webhookId: b.webhook_id, body: JSON.stringify(b.webhook_event ?? null), signature: b.transmission_sig ?? '' }, credential.secret);
        return { verification_status: ok ? 'SUCCESS' : 'FAILURE' };
      });
      done();
    });
  };

  await app.register(api);
  await app.register(api, { prefix: '/paypal' });
}
