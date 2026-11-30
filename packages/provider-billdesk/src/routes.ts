// BillDesk v1.2 (JOSE, HMAC) APIs on the UAT paths. Every call is a POST whose body is a
// compact JWS (content-type application/jose) and needs BD-Traceid and BD-Timestamp headers.
//   POST /payments/ve1_2/orders/create        → order with a redirect link
//   POST /payments/ve1_2/transactions/get     → transaction by orderid
//   POST /payments/ve1_2/refunds/create       → refund a transaction
//   POST /payments/ve1_2/refunds/get          → refund by refundid or merc_refund_ref_no
//   POST /u2/web/v1_2/embeddedsdk             → browser form (mercid, bdorderid, rdata) → pay page
import { randomBytes } from 'node:crypto';
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { decodeJws, signJws, verifyJws } from './jws.ts';
import { bdOrderId, refundId, serializeOrder, serializeRefund, serializeTransaction, transactionId } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/billdesk';
export const SDK_PATH = '/u2/web/v1_2/embeddedsdk';
const API = '/payments/ve1_2';

export interface BilldeskRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

type Body = Partial<Record<string, string>>;

export const findByBdOrderId = (engine: Engine, id: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'billdesk' && bdOrderId(o) === id);
export const clientIdOf = (credential: GatewayCredential): string => credential.extra?.clientId ?? credential.id.toLowerCase();

export async function billdeskRoutes(app: FastifyInstance, options: BilldeskRouteOptions): Promise<void> {
  const { engine } = options;

  await app.register((scope, _opts, done) => {
    scope.addContentTypeParser(['application/jose', 'text/plain'], { parseAs: 'string', bodyLimit: 65_536 }, (_req, body, next) => {
      next(null, body);
    });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ status: kind === 'rate_limit' ? 429 : 500, error_type: 'api_processing_error', error_code: kind === 'rate_limit' ? 'GNRLE0429' : 'GNRLE0500', message: kind === 'rate_limit' ? 'Too many requests' : 'Internal server error' }) });

    // Verifies the JWS and headers, then answers with a JWS signed by the same client.
    const handle = (fn: (body: Body, credential: GatewayCredential, reply: FastifyReply) => { status?: number; body: object }) => (request: FastifyRequest, reply: FastifyReply) => {
      const unauthorized = (message: string) => reply.code(401).send({ status: 401, error_type: 'authentication_error', error_code: 'GNAUE0001', message });
      if (!request.headers['bd-traceid'] || !request.headers['bd-timestamp']) return reply.code(400).send({ status: 400, error_type: 'invalid_request_error', error_code: 'GNRQE0001', message: 'BD-Traceid and BD-Timestamp headers are required' });
      const token = typeof request.body === 'string' ? request.body : '';
      const decoded = decodeJws(token);
      const credential = options.credentials.find((c) => clientIdOf(c) === decoded?.header.clientid);
      if (!decoded || !credential) return unauthorized('Unknown client id or malformed JWS');
      if (!verifyJws(token, credential.secret)) return unauthorized('JWS signature verification failed');
      const body = (decoded.payload ?? {}) as Body;
      if (body.mercid !== credential.id) return unauthorized('mercid does not belong to this client');
      const result = fn(body, credential, reply);
      return reply.code(result.status ?? 200).header('content-type', 'application/jose').header('bd-traceid', String(request.headers['bd-traceid'])).send(signJws(result.body, clientIdOf(credential), credential.secret));
    };
    const error = (status: number, error_code: string, message: string) => ({ status, body: { status, error_type: status === 404 ? 'resource_not_found' : 'invalid_request_error', error_code, message } });

    scope.post(`${API}/orders/create`, handle((b, credential) => {
      const orderid = b.orderid ?? '';
      if (!/^[\w-]{1,35}$/.test(orderid)) return error(422, 'GNRQE0002', 'orderid is required (up to 35 characters)');
      const amount = rupeesToPaise(b.amount);
      if (amount === null || amount < 100) return error(422, 'GNRQE0003', 'amount must be a rupee string like 300.00, at least 1.00');
      if (b.currency !== undefined && b.currency !== '356') return error(422, 'GNRQE0004', 'currency must be 356');
      if (!isSafeRedirectUrl(b.ru ?? '')) return error(422, 'GNRQE0005', 'ru must be an http(s) URL');
      if (engine.findOrderByReference('billdesk', orderid)) return error(409, 'GNRQE0009', 'Duplicate orderid');
      const order = engine.createOrder({ amount, receipt: orderid, gateway: 'billdesk', meta: { ru: b.ru ?? '', mercid: credential.id, rdata: randomBytes(16).toString('hex') } });
      return { body: serializeOrder(order, credential.id, { href: `${options.publicUrl()}${SDK_PATH}`, rdata: order.meta?.rdata ?? '' }) };
    }));

    scope.post(`${API}/transactions/get`, handle((b, credential) => {
      const order = engine.findOrderByReference('billdesk', b.orderid ?? '');
      const payments = order ? engine.listPayments({ orderId: order.id }) : [];
      const payment = payments.find((p) => p.captured) ?? payments[0];
      if (!order || !payment) return error(404, 'TRNFE0001', 'Transaction not found');
      return { body: serializeTransaction(order, payment, credential.id) };
    }));

    scope.post(`${API}/refunds/create`, handle((b, credential) => {
      const payment = engine.listPayments().find((p) => p.gateway === 'billdesk' && transactionId(p) === b.transactionid);
      const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!payment || !order) return error(404, 'TRNFE0001', 'Transaction not found');
      if (!payment.captured) return error(422, 'RFNDE0001', 'Only successful transactions can be refunded');
      const ref = b.merc_refund_ref_no ?? '';
      if (!/^[\w-]{1,35}$/.test(ref)) return error(422, 'RFNDE0002', 'merc_refund_ref_no is required');
      if (engine.findRefundByReference('billdesk', ref)) return error(409, 'RFNDE0003', 'Duplicate merc_refund_ref_no');
      const amount = rupeesToPaise(b.refund_amount);
      if (amount === null || amount === 0) return error(422, 'RFNDE0004', 'refund_amount must be a rupee string');
      try {
        return { body: serializeRefund(engine.createRefund(payment.id, { amount, receipt: ref }), order, payment, credential.id) };
      } catch (e) {
        return error(422, 'RFNDE0005', e instanceof Error ? e.message : 'Refund failed');
      }
    }));

    scope.post(`${API}/refunds/get`, handle((b, credential) => {
      const refund = engine.listRefunds().find((r) => (b.refundid && refundId(r) === b.refundid) || (b.merc_refund_ref_no && r.receipt === b.merc_refund_ref_no));
      const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
      const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!refund || !payment || !order || order.gateway !== 'billdesk') return error(404, 'RFNDE0404', 'Refund not found');
      return { body: serializeRefund(refund, order, payment, credential.id) };
    }));

    done();
  });

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 8_192 });
    scope.post<{ Body: Body }>(SDK_PATH, (request, reply) => {
      const order = findByBdOrderId(engine, request.body?.bdorderid ?? '');
      if (!order || order.meta?.mercid !== request.body?.mercid || order.meta?.rdata !== request.body?.rdata) return reply.code(400).send({ status: 400, error_code: 'GNRQE0010', message: 'Invalid mercid, bdorderid or rdata' });
      return reply.redirect(`${PAY_PATH}/${bdOrderId(order)}`, 303);
    });
  });
}
