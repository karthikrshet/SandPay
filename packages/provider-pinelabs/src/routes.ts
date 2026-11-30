// Pine Labs Plural APIs (online v2), with the same paths as the UAT host:
//   POST /api/auth/v1/token                 → Bearer access_token
//   POST /api/checkout/v1/orders            → hosted checkout: redirect_url
//   GET  /api/pay/v1/orders/:order_id       → order with payments
//   PUT  /api/pay/v1/orders/:order_id/cancel
//   POST /api/pay/v1/refunds/:order_id      → refund order
//   GET  /api/pay/v1/refunds/:refund_id     → refund status (SandPay convenience)
import { randomBytes } from 'node:crypto';
import type { Engine, Order } from '@sandpay/core';
import { applyStatusChaos, installApiFaults, isSafeRedirectUrl, safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { pluralOrderId, pluralRefundId, serializeOrder, serializeRefund } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/pinelabs';
const TOKEN_TTL_SECONDS = 3600;

export interface PinelabsRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

interface Amount {
  value?: number;
  currency?: string;
}

const fail = (reply: FastifyReply, status: number, code: string, message: string) => reply.code(status).send({ code, message });

export const findPluralOrder = (engine: Engine, id: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'pinelabs' && pluralOrderId(o) === id);

export async function pinelabsRoutes(app: FastifyInstance, options: PinelabsRouteOptions): Promise<void> {
  const { engine } = options;
  const tokens = new Map<string, { expiresAt: number; merchantId: string }>();

  await app.register(
    async (scope) => {
      scope.post<{ Body: { client_id?: string; client_secret?: string; grant_type?: string } }>('/auth/v1/token', (request, reply) => {
        const b = request.body ?? {};
        if (b.grant_type !== 'client_credentials') return fail(reply, 400, 'INVALID_REQUEST', 'grant_type must be client_credentials');
        const credential = options.credentials.find((c) => c.id === b.client_id);
        if (!credential || !safeEqual(credential.secret, b.client_secret ?? '')) return fail(reply, 401, 'UNAUTHORIZED', 'Invalid client credentials');
        const token = randomBytes(24).toString('base64url');
        const expiresAt = engine.now() + TOKEN_TTL_SECONDS;
        tokens.set(token, { expiresAt, merchantId: credential.extra?.merchantId ?? '' });
        return reply.send({ access_token: token, expires_at: new Date(expiresAt * 1000).toISOString() });
      });

      await scope.register((api, _o, done) => {
        api.addHook('onRequest', (request, reply, next) => {
          const token = /^Bearer\s+(\S+)$/.exec(request.headers.authorization ?? '')?.[1];
          const entry = token ? tokens.get(token) : undefined;
          if (entry && entry.expiresAt > engine.now()) {
            next();
            return;
          }
          void fail(reply, 401, 'UNAUTHORIZED', 'Access token is missing, invalid or expired');
        });
        installApiFaults(api, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void fail(reply, kind === 'rate_limit' ? 429 : 500, kind === 'rate_limit' ? 'TOO_MANY_REQUESTS' : 'INTERNAL_SERVER_ERROR', kind === 'rate_limit' ? 'Too many requests' : 'Internal server error') });
        const merchantOf = (authorization: string | undefined) => tokens.get(/^Bearer\s+(\S+)$/.exec(authorization ?? '')?.[1] ?? '')?.merchantId ?? '';

        interface CheckoutBody {
          merchant_order_reference?: string;
          order_amount?: Amount;
          callback_url?: string;
          purchase_details?: { customer?: { email_id?: string; first_name?: string; mobile_number?: string; customer_id?: string } };
          notes?: string;
        }

        api.post<{ Body: CheckoutBody }>('/checkout/v1/orders', (request, reply) => {
          const b = request.body ?? {};
          const ref = b.merchant_order_reference ?? '';
          if (!/^[\w-]{1,50}$/.test(ref)) return fail(reply, 400, 'INVALID_REQUEST', 'merchant_order_reference is required');
          const amount = b.order_amount?.value;
          if (!Number.isSafeInteger(amount) || (amount ?? 0) < 100) return fail(reply, 400, 'INVALID_REQUEST', 'order_amount.value must be an integer in paise, at least 100');
          if (b.callback_url && !isSafeRedirectUrl(b.callback_url)) return fail(reply, 400, 'INVALID_REQUEST', 'callback_url must be http(s)');
          if (engine.findOrderByReference('pinelabs', ref)) return fail(reply, 400, 'DUPLICATE_REQUEST', 'merchant_order_reference already exists');
          const customer = b.purchase_details?.customer ?? {};
          const order = engine.createOrder({
            amount: amount ?? 0,
            currency: b.order_amount?.currency ?? 'INR',
            receipt: ref,
            gateway: 'pinelabs',
            meta: { ...(b.callback_url && { callback_url: b.callback_url }), ...(customer.email_id && { email: customer.email_id }), ...(customer.mobile_number && { phone: customer.mobile_number }) },
          });
          const id = pluralOrderId(order);
          return reply.send({ token: `tok_${id}`, order_id: id, redirect_url: `${options.publicUrl()}${PAY_PATH}/${id}`, response_code: 200, response_message: 'Order Creation Successful' });
        });

        api.get<{ Params: { id: string } }>('/pay/v1/orders/:id', (request, reply) => {
          const order = findPluralOrder(engine, request.params.id);
          if (!order) return fail(reply, 404, 'ORDER_NOT_FOUND', 'No order found for the given order id');
          if (applyStatusChaos(order, reply, { sendTimeout: (r) => void fail(r, 504, 'GATEWAY_TIMEOUT', 'Request timed out') })) return reply;
          return { data: serializeOrder(order, engine.listPayments({ orderId: order.id }), merchantOf(request.headers.authorization)) };
        });

        api.put<{ Params: { id: string } }>('/pay/v1/orders/:id/cancel', (request, reply) => {
          const order = findPluralOrder(engine, request.params.id);
          if (!order) return fail(reply, 404, 'ORDER_NOT_FOUND', 'No order found for the given order id');
          if (order.status === 'paid') return fail(reply, 400, 'INVALID_REQUEST', 'A processed order cannot be cancelled');
          const cancelled = engine.updateOrderMeta(order.id, { cancelled: '1' });
          return { data: serializeOrder(cancelled, engine.listPayments({ orderId: order.id }), merchantOf(request.headers.authorization)) };
        });

        api.post<{ Params: { id: string }; Body: { merchant_order_reference?: string; refund_amount?: Amount } }>('/pay/v1/refunds/:id', (request, reply) => {
          const order = findPluralOrder(engine, request.params.id);
          if (!order) return fail(reply, 404, 'ORDER_NOT_FOUND', 'No order found for the given order id');
          const b = request.body ?? {};
          const ref = b.merchant_order_reference ?? '';
          if (!/^[\w-]{1,50}$/.test(ref)) return fail(reply, 400, 'INVALID_REQUEST', 'merchant_order_reference is required for refunds');
          if (engine.findRefundByReference('pinelabs', ref)) return fail(reply, 400, 'DUPLICATE_REQUEST', 'merchant_order_reference already exists');
          const payment = engine.listPayments({ orderId: order.id }).find((p) => p.captured);
          if (!payment) return fail(reply, 400, 'INVALID_REQUEST', 'Only processed orders can be refunded');
          const value = b.refund_amount?.value;
          if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) return fail(reply, 400, 'INVALID_REQUEST', 'refund_amount.value must be a positive integer in paise');
          try {
            const refund = engine.createRefund(payment.id, { ...(value !== undefined && { amount: value }), receipt: ref });
            return { data: serializeRefund(refund, order, merchantOf(request.headers.authorization)) };
          } catch (error) {
            return fail(reply, 400, 'INVALID_REQUEST', error instanceof Error ? error.message : 'Refund failed');
          }
        });

        api.get<{ Params: { id: string } }>('/pay/v1/refunds/:id', (request, reply) => {
          const refund = engine.listRefunds().find((r) => pluralRefundId(r) === request.params.id);
          const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
          const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
          if (!refund || !order || order.gateway !== 'pinelabs') return fail(reply, 404, 'ORDER_NOT_FOUND', 'No refund found');
          return { data: serializeRefund(refund, order, merchantOf(request.headers.authorization)) };
        });
        done();
      });
    },
    { prefix: '/api' },
  );
}
