// Instamojo API v2, on the same paths as test.instamojo.com:
//   POST /oauth2/token/                      client_credentials → Bearer token
//   POST /v2/payment_requests/               create (form or JSON, rupees)
//   GET  /v2/payment_requests/:id/           fetch
//   GET  /v2/payments/:id/                   fetch a payment
//   POST /v2/payments/:id/refund/            refund
//   GET  /v2/refunds/:id/                    fetch a refund
//   GET  /@sandpay/:requestId/               the payment page (longurl)
import { randomBytes } from 'node:crypto';
import formbody from '@fastify/formbody';
import type { Engine } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, safeEqual, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { paymentId, refundId, serializePayment, serializeRefund, serializeRequest } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/instamojo';
export const TOKEN_TTL_SECONDS = 36_000;

export interface InstamojoRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

type Body = Partial<Record<string, string | boolean | number>>;
const str = (v: string | boolean | number | null | undefined): string | undefined => (v === undefined || v === null ? undefined : String(v));
const fail = (reply: FastifyReply, status: number, message: string | Record<string, string[]>) => reply.code(status).send({ success: false, message });

export async function instamojoRoutes(app: FastifyInstance, options: InstamojoRouteOptions): Promise<void> {
  const { engine } = options;
  const tokens = new Map<string, number>();

  await app.register(async (scope) => {
    await scope.register(formbody);

    scope.post<{ Body: Body }>('/oauth2/token/', (request, reply) => {
      const body = request.body ?? {};
      if (body.grant_type !== 'client_credentials') return reply.code(400).send({ error: 'unsupported_grant_type' });
      const credential = options.credentials.find((c) => c.id === str(body.client_id));
      if (!credential || !safeEqual(credential.secret, str(body.client_secret) ?? '')) return reply.code(401).send({ error: 'invalid_client' });
      const token = randomBytes(20).toString('hex');
      tokens.set(token, engine.now() + TOKEN_TTL_SECONDS);
      return reply.send({ access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS, scope: 'read write' });
    });

    scope.get<{ Params: { id: string } }>('/@sandpay/:id/', (request, reply) => reply.redirect(`${PAY_PATH}/${encodeURIComponent(request.params.id)}`, 303));

    await scope.register((api, _o, done) => {
      api.addHook('onRequest', (request, reply, next) => {
        const token = /^Bearer\s+(\S+)$/.exec(request.headers.authorization ?? '')?.[1];
        const expires = token ? tokens.get(token) : undefined;
        if (expires !== undefined && expires > engine.now()) {
          next();
          return;
        }
        void fail(reply, 401, 'Authentication credentials were not provided or are invalid.');
      });
      installApiFaults(api, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void fail(reply, kind === 'rate_limit' ? 429 : 500, kind === 'rate_limit' ? 'Request was throttled.' : 'Something went wrong.') });
      const base = () => options.publicUrl();

      api.post<{ Body: Body }>('/v2/payment_requests/', (request, reply) => {
        const b = request.body ?? {};
        const errors: Record<string, string[]> = {};
        const amount = rupeesToPaise(str(b.amount));
        if (amount === null || amount < 900) errors.amount = ['Ensure this value is greater than or equal to 9.'];
        const purpose = str(b.purpose) ?? '';
        if (!purpose || purpose.length > 30) errors.purpose = ['This field is required and must be at most 30 characters.'];
        for (const field of ['redirect_url', 'webhook'] as const) {
          const url = str(b[field]);
          if (url && !isSafeRedirectUrl(url)) errors[field] = ['Enter a valid URL.'];
        }
        if (Object.keys(errors).length > 0) return fail(reply, 400, errors);
        const id = randomBytes(16).toString('hex');
        const meta: Record<string, string> = { purpose };
        for (const field of ['buyer_name', 'email', 'phone', 'redirect_url', 'webhook', 'allow_repeated_payments', 'send_email', 'send_sms', 'expires_at']) {
          const value = str(b[field]);
          if (value) meta[field] = value;
        }
        const order = engine.createOrder({ amount: amount ?? 0, receipt: id, gateway: 'instamojo', meta });
        return reply.code(201).send(serializeRequest(order, [], base()));
      });

      api.get<{ Params: { id: string } }>('/v2/payment_requests/:id/', (request, reply) => {
        const order = engine.findOrderByReference('instamojo', request.params.id);
        if (!order) return fail(reply, 404, 'Not found.');
        return serializeRequest(order, engine.listPayments({ orderId: order.id }), base());
      });

      const findPayment = (id: string) => engine.listPayments().find((p) => p.gateway === 'instamojo' && paymentId(p) === id);

      api.get<{ Params: { id: string } }>('/v2/payments/:id/', (request, reply) => {
        const payment = findPayment(request.params.id);
        const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
        if (!payment || !order) return fail(reply, 404, 'Not found.');
        return serializePayment(payment, order, base());
      });

      api.post<{ Params: { id: string }; Body: Body }>('/v2/payments/:id/refund/', (request, reply) => {
        const payment = findPayment(request.params.id);
        if (!payment) return fail(reply, 404, 'Not found.');
        const b = request.body ?? {};
        const transactionId = str(b.transaction_id) ?? '';
        if (!/^[\w-]{1,50}$/.test(transactionId)) return fail(reply, 400, { transaction_id: ['This field is required.'] });
        if (engine.findRefundByReference('instamojo', transactionId)) return fail(reply, 400, { transaction_id: ['A refund with this transaction_id already exists.'] });
        const type = str(b.type) ?? 'RFD';
        if (!['RFD', 'TNR', 'QFL', 'QNR', 'EWN', 'TAN', 'PTH'].includes(type)) return fail(reply, 400, { type: ['Invalid refund type.'] });
        const amount = b.refund_amount === undefined ? payment.amount - payment.amountRefunded : rupeesToPaise(str(b.refund_amount));
        if (amount === null || amount <= 0) return fail(reply, 400, { refund_amount: ['Enter a valid amount.'] });
        try {
          const refund = engine.createRefund(payment.id, { amount, receipt: transactionId, notes: { type, body: str(b.body) ?? '' } });
          return reply.code(201).send({ refund: serializeRefund(refund, engine.getPayment(payment.id)), success: true });
        } catch (error) {
          return fail(reply, 400, error instanceof Error ? error.message : 'Refund failed');
        }
      });

      api.get<{ Params: { id: string } }>('/v2/refunds/:id/', (request, reply) => {
        const refund = engine.listRefunds().find((r) => refundId(r) === request.params.id && engine.findPayment(r.paymentId)?.gateway === 'instamojo');
        if (!refund) return fail(reply, 404, 'Not found.');
        return serializeRefund(refund, engine.getPayment(refund.paymentId));
      });
      done();
    });
  });
}
