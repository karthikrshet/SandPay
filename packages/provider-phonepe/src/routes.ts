// The PhonePe PG v2 REST API. Served under both the sandbox and production path prefixes,
// so an SDK only needs its host changed: /apis/pg-sandbox/… and /apis/pg/… (plus the
// identity-manager path the production SDK uses for tokens).
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { applyStatusChaos, installApiFaults, isSafeRedirectUrl, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { checkClient, type TokenStore } from './auth.ts';
import { badRequest, gatewayTimeout, internalError, orderNotFound, refundNotFound, routeNotFound, toPhonePeError, tooManyRequests, unauthorized, type PhonePeError } from './errors.ts';
import { toOrderId } from './ids.ts';
import { firstIssue, payRequest, refundRequest, tokenForm } from './schemas.ts';
import { DEFAULT_EXPIRE_AFTER, expireAtMs, serializeOrderStatus, serializeRefundStatus } from './serializers.ts';
import { phonepeSubscriptionRoutes } from './subscriptions.ts';

export const API_PREFIXES = ['/apis/pg-sandbox', '/apis/pg'] as const;
export const TOKEN_PREFIXES = ['/apis/pg-sandbox', '/apis/identity-manager'] as const;
export const PAY_PATH = '/_sandpay/pay/phonepe';

export interface PhonePeRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  tokens: TokenStore;
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
  odds?: () => OutcomeOdds | null;
}

const send = (reply: FastifyReply, error: PhonePeError) => reply.code(error.status).send(error.toJSON());

function scopeErrors(app: FastifyInstance, notFound: boolean): void {
  app.setErrorHandler((error, _request, reply) => send(reply, toPhonePeError(error)));
  // One not-found handler per prefix: the token scope shares /apis/pg-sandbox with the API.
  if (notFound) app.setNotFoundHandler((_request, reply) => send(reply, routeNotFound()));
}

export async function phonepeRoutes(app: FastifyInstance, options: PhonePeRouteOptions): Promise<void> {
  const { engine, tokens } = options;
  const findOrder = (merchantOrderId: string): Order => {
    const order = engine.findOrderByReference('phonepe', merchantOrderId);
    if (!order) throw orderNotFound();
    return order;
  };

  for (const prefix of TOKEN_PREFIXES) {
    await app.register(
      async (scope) => {
        await scope.register(formbody);
        scopeErrors(scope, false);
        scope.post('/v1/oauth/token', (request, reply) => {
          const parsed = tokenForm.safeParse(request.body);
          if (!parsed.success) return send(reply, badRequest(firstIssue(parsed.error)));
          const credential = checkClient(options.credentials, parsed.data);
          if (!credential) return send(reply, unauthorized('Invalid client credentials'));
          return tokens.issue(credential.id, engine.now());
        });
      },
      { prefix },
    );
  }

  for (const prefix of API_PREFIXES) {
    await app.register(
      (scope, _opts, done) => {
        scopeErrors(scope, true);
        scope.addHook('onRequest', (request, reply, next) => {
          if (tokens.verify(request.headers.authorization, engine.now())) {
            next();
            return;
          }
          void send(reply, unauthorized());
        });
        installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void send(reply, kind === 'rate_limit' ? tooManyRequests() : internalError()) });

        const createOrder = (body: unknown) => {
          const parsed = payRequest.safeParse(body);
          if (!parsed.success) throw badRequest(firstIssue(parsed.error));
          const request = parsed.data;
          if (engine.findOrderByReference('phonepe', request.merchantOrderId)) throw badRequest('merchantOrderId already exists');
          const redirectUrl = request.paymentFlow.merchantUrls?.redirectUrl;
          if (redirectUrl && !isSafeRedirectUrl(redirectUrl)) throw badRequest('paymentFlow.merchantUrls.redirectUrl must be http(s)');
          const expireAfter = request.expireAfter ?? DEFAULT_EXPIRE_AFTER;
          const order = engine.createOrder({
            amount: request.amount,
            receipt: request.merchantOrderId,
            gateway: 'phonepe',
            meta: {
              expireAt: String((engine.now() + expireAfter) * 1000),
              ...(redirectUrl && { redirectUrl }),
              ...(request.metaInfo && { metaInfo: JSON.stringify(request.metaInfo) }),
              ...(request.paymentFlow.message && { message: request.paymentFlow.message }),
            },
          });
          return order;
        };

        scope.post('/checkout/v2/pay', (request) => {
          const order = createOrder(request.body);
          return { orderId: toOrderId(order.id), state: 'PENDING', expireAt: expireAtMs(order), redirectUrl: `${options.publicUrl()}${PAY_PATH}/${toOrderId(order.id)}` };
        });

        // Mobile SDK flow: the app opens PhonePe with this token instead of a redirect URL.
        scope.post('/checkout/v2/sdk/order', (request) => {
          const order = createOrder(request.body);
          return { orderId: toOrderId(order.id), state: 'PENDING', expireAt: expireAtMs(order), token: toOrderId(order.id) };
        });

        scope.get<{ Params: { merchantOrderId: string }; Querystring: { details?: string; errorContext?: string } }>('/checkout/v2/order/:merchantOrderId/status', (request, reply) => {
          const order = findOrder(request.params.merchantOrderId);
          if (applyStatusChaos(order, reply, { sendTimeout: (r) => void send(r, gatewayTimeout()) })) return reply;
          return serializeOrderStatus(order, engine.listPayments({ orderId: order.id }), { details: request.query.details === 'true', errorContext: request.query.errorContext === 'true', nowMs: engine.clock.now() });
        });

        scope.post('/payments/v2/refund', (request) => {
          const parsed = refundRequest.safeParse(request.body);
          if (!parsed.success) throw badRequest(firstIssue(parsed.error));
          const { merchantRefundId, originalMerchantOrderId, amount } = parsed.data;
          if (engine.findRefundByReference('phonepe', merchantRefundId)) throw badRequest('merchantRefundId already exists');
          const order = findOrder(originalMerchantOrderId);
          const payment = engine.listPayments({ orderId: order.id }).find((p) => p.status === 'captured');
          if (!payment) throw badRequest('Refund is allowed only on completed orders');
          const refund = engine.createRefund(payment.id, { amount, receipt: merchantRefundId });
          return { refundId: serializeRefundStatus(refund, order, payment).refundId, amount: refund.amount, state: refund.status === 'processed' ? 'COMPLETED' : 'PENDING' };
        });

        scope.get<{ Params: { merchantRefundId: string } }>('/payments/v2/refund/:merchantRefundId/status', (request) => {
          const refund = engine.findRefundByReference('phonepe', request.params.merchantRefundId);
          if (!refund) throw refundNotFound();
          const payment = engine.getPayment(refund.paymentId);
          return serializeRefundStatus(refund, engine.getOrder(payment.orderId ?? ''), payment);
        });

        phonepeSubscriptionRoutes(scope, { engine, publicUrl: options.publicUrl, random: options.random, ...(options.odds && { odds: options.odds }) });
        done();
      },
      { prefix },
    );
  }
}
