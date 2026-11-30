// Juspay's HyperCheckout and Order APIs, with the same paths as sandbox.juspay.in under
// a /juspay prefix (their bare /orders/:id would collide with the dashboard), so the SDK
// base URL becomes http://127.0.0.1:4010/juspay:
//   POST /juspay/session                       → payment_links.web + sdk_payload
//   POST /juspay/orders                        → create an order (form or JSON)
//   GET  /juspay/orders/:order_id              → order status
//   POST /juspay/orders/:order_id/refunds      → refund (unique_request_id, amount)
// Auth: Basic base64(api_key:) and the x-merchantid header.
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { applyStatusChaos, installApiFaults, isSafeRedirectUrl, rupeesToPaise, safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { juspayId, serializeOrder } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/juspay';
export const API_PREFIX = '/juspay';

export interface JuspayRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

type Body = Partial<Record<string, string | number | boolean>>;
const str = (v: string | number | boolean | undefined): string | undefined => (v === undefined ? undefined : String(v));
const fail = (reply: FastifyReply, status: number, error_code: string, error_message: string) => reply.code(status).send({ status: 'error', error_code, error_message, error_info: { code: error_code, user_message: error_message } });

export async function juspayRoutes(app: FastifyInstance, options: JuspayRouteOptions): Promise<void> {
  const { engine } = options;

  await app.register(async (scope) => {
    await scope.register(formbody);
    // Resolved per request (never shared state) from the Basic auth API key.
    const credentialOf = (authorization: string | undefined) => {
      const encoded = /^Basic\s+(\S+)$/.exec(authorization ?? '')?.[1];
      const apiKey = encoded ? Buffer.from(encoded, 'base64').toString('utf8').replace(/:$/, '') : '';
      return options.credentials.find((c) => safeEqual(c.id, apiKey));
    };
    const merchantOf = (authorization: string | undefined) => credentialOf(authorization)?.extra?.merchantId ?? '';
    scope.addHook('onRequest', (request, reply, next) => {
      const credential = credentialOf(request.headers.authorization);
      const header = request.headers['x-merchantid'];
      const mid = credential?.extra?.merchantId ?? '';
      if (!credential) {
        void fail(reply, 401, 'access_denied', 'Invalid API key');
        return;
      }
      if (header !== undefined && header !== mid) {
        void fail(reply, 401, 'access_denied', 'x-merchantid does not match the API key');
        return;
      }
      next();
    });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void fail(reply, kind === 'rate_limit' ? 429 : 500, kind === 'rate_limit' ? 'too_many_requests' : 'internal_error', kind === 'rate_limit' ? 'Too many requests' : 'Internal error') });

    const createOrder = (b: Body, reply: FastifyReply): Order | null => {
      const orderId = str(b.order_id) ?? '';
      if (!/^[\w-]{1,21}$/.test(orderId)) return (fail(reply, 400, 'invalid_request_error', 'order_id is required (alphanumeric, at most 21 characters)'), null);
      const amount = rupeesToPaise(str(b.amount));
      if (amount === null || amount < 100) return (fail(reply, 400, 'invalid_request_error', 'amount must be at least 1.00'), null);
      const returnUrl = str(b.return_url);
      if (returnUrl && !isSafeRedirectUrl(returnUrl)) return (fail(reply, 400, 'invalid_request_error', 'return_url must be http(s)'), null);
      if (engine.findOrderByReference('juspay', orderId)) return (fail(reply, 400, 'invalid_request_error', 'Order already exists with the given order_id'), null);
      const meta: Record<string, string> = {};
      for (const field of ['customer_id', 'customer_email', 'customer_phone', 'return_url', 'description', 'first_name', 'last_name', 'udf1', 'udf2', 'udf3']) {
        const value = str(b[field]);
        if (value) meta[field] = value;
      }
      return engine.createOrder({ amount, currency: str(b.currency) ?? 'INR', receipt: orderId, gateway: 'juspay', meta });
    };

    scope.post<{ Body: Body }>('/session', (request, reply) => {
      const b = request.body ?? {};
      if (!b.customer_id) return fail(reply, 400, 'invalid_request_error', 'customer_id is required');
      if (!b.payment_page_client_id) return fail(reply, 400, 'invalid_request_error', 'payment_page_client_id is required');
      const order = createOrder(b, reply);
      if (!order) return reply;
      const web = `${options.publicUrl()}${PAY_PATH}/${juspayId(order)}`;
      return reply.send({
        status: 'NEW',
        id: juspayId(order),
        order_id: order.receipt,
        payment_links: { web, expiry: new Date((order.createdAt + 900) * 1000).toISOString() },
        sdk_payload: {
          requestId: juspayId(order),
          service: 'in.juspay.hyperpay',
          payload: { clientId: str(b.payment_page_client_id), merchantId: merchantOf(request.headers.authorization), action: str(b.action) ?? 'paymentPage', orderId: order.receipt, amount: str(b.amount), customerId: str(b.customer_id), returnUrl: str(b.return_url) ?? '', clientAuthToken: `tkn_${juspayId(order)}` },
        },
      });
    });

    scope.post<{ Body: Body }>('/orders', (request, reply) => {
      const order = createOrder(request.body ?? {}, reply);
      if (!order) return reply;
      const web = `${options.publicUrl()}${PAY_PATH}/${juspayId(order)}`;
      return reply.send({ status: 'CREATED', id: juspayId(order), order_id: order.receipt, payment_links: { web, iframe: web, mobile: web } });
    });

    const refundsOf = (order: Order) => {
      const ids = new Set(engine.listPayments({ orderId: order.id }).map((p) => p.id));
      return engine.listRefunds().filter((r) => ids.has(r.paymentId));
    };

    scope.get<{ Params: { orderId: string } }>('/orders/:orderId', (request, reply) => {
      const order = engine.findOrderByReference('juspay', request.params.orderId);
      if (!order) return fail(reply, 404, 'object_not_found', 'Order not found');
      if (applyStatusChaos(order, reply, { sendTimeout: (r) => void fail(r, 504, 'gateway_timeout', 'Request timed out') })) return reply;
      return serializeOrder(order, engine.listPayments({ orderId: order.id }), refundsOf(order), merchantOf(request.headers.authorization));
    });

    scope.post<{ Params: { orderId: string }; Body: Body }>('/orders/:orderId/refunds', (request, reply) => {
      const order = engine.findOrderByReference('juspay', request.params.orderId);
      if (!order) return fail(reply, 404, 'object_not_found', 'Order not found');
      const b = request.body ?? {};
      const unique = str(b.unique_request_id) ?? '';
      if (!/^[\w-]{1,40}$/.test(unique)) return fail(reply, 400, 'invalid_request_error', 'unique_request_id is required');
      if (engine.findRefundByReference('juspay', unique)) return fail(reply, 400, 'invalid_request_error', 'Duplicate unique_request_id');
      const amount = rupeesToPaise(str(b.amount));
      const payment = engine.listPayments({ orderId: order.id }).find((p) => p.captured);
      if (!payment) return fail(reply, 400, 'invalid_request_error', 'Order is not charged');
      if (amount === null || amount === 0) return fail(reply, 400, 'invalid_request_error', 'Invalid amount');
      try {
        engine.createRefund(payment.id, { amount, receipt: unique });
      } catch (error) {
        return fail(reply, 400, 'invalid_request_error', error instanceof Error ? error.message : 'Refund failed');
      }
      return serializeOrder(engine.getOrder(order.id), engine.listPayments({ orderId: order.id }), refundsOf(order), merchantOf(request.headers.authorization));
    });
  }, { prefix: API_PREFIX });
}
