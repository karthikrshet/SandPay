// The Cashfree PG REST API under /pg (the SDK base URL is https://sandbox.cashfree.com/pg,
// so only the host changes): orders, order pay (S2S), payments, refunds and termination.
import { randomBytes } from 'node:crypto';
import type { Engine, Order, PaymentAttemptInput } from '@sandpay/core';
import { applyStatusChaos, findOutcome, installApiFaults, isSafeRedirectUrl, MAGIC_VPAS, resolveOutcome, rollOutcome, scheduleNotes, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import { appIntent, buildUpiIntent, isValidVpa, qrSvg } from '@sandpay/upi';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { authenticate } from './auth.ts';
import { apiError, conflict, invalid, notFound, rateLimited, timeout, toCashfreeError, type CashfreeError } from './errors.ts';
import { numericId } from './format.ts';
import { createOrderRequest, firstIssue, orderPayRequest, refundRequest, terminateOrderRequest } from './schemas.ts';
import { cashfreeLinkRoutes } from './links.ts';
import { orderStatus, serializeOrder, serializePayment, serializeRefund } from './serializers.ts';
import { cashfreeSubscriptionRoutes } from './subscriptions.ts';

export const PAY_PATH = '/_sandpay/pay/cashfree';
/** Seconds a UPI collect request waits for the customer before resolving. */
export const COLLECT_DELAY_SECONDS = 5;

export interface CashfreeRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  publicUrl: () => string;
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
  odds?: () => OutcomeOdds | null;
}

const send = (reply: FastifyReply, error: CashfreeError) => reply.code(error.status).send(error.toJSON());

export const findBySession = (engine: Engine, session: string): Order | undefined =>
  engine.listOrders().find((o) => o.gateway === 'cashfree' && o.meta?.session === session);

export function cashfreeRoutes(app: FastifyInstance, options: CashfreeRouteOptions, done: (err?: Error) => void): void {
  const { engine } = options;
  const findOrder = (orderId: string): Order => {
    const order = engine.findOrderByReference('cashfree', orderId);
    if (!order) throw notFound('order');
    return order;
  };

  app.setErrorHandler((error, _request, reply) => send(reply, toCashfreeError(error)));
  app.setNotFoundHandler((_request, reply) => send(reply, notFound('route')));
  app.addHook('onRequest', (request, reply, next) => {
    const result = authenticate(request.headers, options.credentials);
    if (result.ok) {
      next();
      return;
    }
    void send(reply, result.error);
  });
  installApiFaults(app, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void send(reply, kind === 'rate_limit' ? rateLimited() : apiError()) });

  app.post('/orders', (request) => {
    const parsed = createOrderRequest.safeParse(request.body);
    if (!parsed.success) throw invalid(firstIssue(parsed.error));
    const body = parsed.data;
    const orderId = body.order_id ?? `order_${randomBytes(9).toString('hex')}`;
    if (engine.findOrderByReference('cashfree', orderId)) throw conflict('order with same order_id already exists');
    for (const url of [body.order_meta?.return_url, body.order_meta?.notify_url]) {
      if (url && !isSafeRedirectUrl(url.replace('{order_id}', 'x'))) throw invalid('order_meta urls must be http(s)');
    }
    const expiry = body.order_expiry_time ? Math.floor(Date.parse(body.order_expiry_time) / 1000) : null;
    if (expiry !== null && expiry <= engine.now()) throw invalid('order_expiry_time must be in the future');
    const order = engine.createOrder({
      amount: body.order_amount,
      receipt: orderId,
      gateway: 'cashfree',
      meta: {
        session: `session_${randomBytes(24).toString('base64url')}`,
        cfOrderId: numericId(`order_${orderId}`),
        customer: JSON.stringify(body.customer_details),
        ...(body.order_meta?.return_url && { returnUrl: body.order_meta.return_url }),
        ...(body.order_meta?.notify_url && { notifyUrl: body.order_meta.notify_url }),
        ...(body.order_meta?.payment_methods && { paymentMethods: body.order_meta.payment_methods }),
        ...(body.order_note && { note: body.order_note }),
        ...(body.order_tags && { tags: JSON.stringify(body.order_tags) }),
        ...(expiry !== null && { expiresAt: String(expiry) }),
      },
    });
    return serializeOrder(order, engine.now());
  });

  app.get<{ Params: { orderId: string } }>('/orders/:orderId', (request, reply) => {
    const order = findOrder(request.params.orderId);
    if (applyStatusChaos(order, reply, { sendTimeout: (r) => void send(r, timeout()) })) return reply;
    return serializeOrder(order, engine.now());
  });

  app.patch<{ Params: { orderId: string } }>('/orders/:orderId', (request) => {
    if (!terminateOrderRequest.safeParse(request.body).success) throw invalid('order_status : only TERMINATED is supported');
    const order = findOrder(request.params.orderId);
    if (order.status === 'paid') throw invalid('order is already paid and cannot be terminated');
    if (engine.listPayments({ orderId: order.id }).some((p) => p.status === 'created')) throw invalid('order has a pending payment and cannot be terminated');
    return serializeOrder(engine.updateOrderMeta(order.id, { terminated: '1' }), engine.now());
  });

  app.get<{ Params: { orderId: string } }>('/orders/:orderId/payments', (request, reply) => {
    const order = findOrder(request.params.orderId);
    if (applyStatusChaos(order, reply, { sendTimeout: (r) => void send(r, timeout()) })) return reply;
    return engine.listPayments({ orderId: order.id }).map((p) => serializePayment(p, order));
  });

  app.get<{ Params: { orderId: string; paymentId: string } }>('/orders/:orderId/payments/:paymentId', (request) => {
    const order = findOrder(request.params.orderId);
    const payment = engine.listPayments({ orderId: order.id }).find((p) => numericId(p.id) === request.params.paymentId);
    if (!payment) throw notFound('payment');
    return serializePayment(payment, order);
  });

  // Order Pay: pay server-to-server with a payment session (UPI collect/intent/QR, ...).
  app.post('/orders/sessions', (request) => {
    const parsed = orderPayRequest.safeParse(request.body);
    if (!parsed.success) throw invalid(firstIssue(parsed.error));
    const order = findBySession(engine, parsed.data.payment_session_id);
    if (!order) throw invalid('payment_session_id is invalid', 'payment_session_id_invalid');
    const state = orderStatus(order, engine.now());
    if (state !== 'ACTIVE') throw invalid(`order is ${state.toLowerCase()} and cannot be paid`, 'order_inactive');
    const method = parsed.data.payment_method;
    const hostedUrl = `${options.publicUrl()}${PAY_PATH}/${order.meta?.session ?? ''}`;

    if (method.upi) {
      const vpa = method.upi.upi_id ?? null;
      if (method.upi.channel === 'collect' && (!vpa || !isValidVpa(vpa))) throw invalid('payment_method.upi.upi_id : a valid UPI id is required for collect');
      const odds = options.odds?.() ?? null;
      // Magic UPI ids win; otherwise the simulator odds decide (success when none are set).
      const magic = vpa ? MAGIC_VPAS[vpa.trim().toLowerCase()] : undefined;
      const final = (magic && findOutcome(magic)) || (odds ? rollOutcome(odds, options.random) : resolveOutcome({ outcomeId: 'success', method: 'upi' }));
      const flow = method.upi.channel === 'collect' ? 'collect' : method.upi.channel === 'qrcode' ? 'qr' : 'intent';
      // The customer approves on their phone a few seconds later.
      const attempt: PaymentAttemptInput = { orderId: order.id, method: 'upi', upiFlow: flow, vpa: vpa ?? 'success@sandpay', outcome: { kind: 'pending' }, notes: scheduleNotes(engine.now() + COLLECT_DELAY_SECONDS, final.id) };
      const payment = engine.attemptPayment(attempt);
      const intent = buildUpiIntent({ payeeVpa: 'merchant@sandpay', payeeName: 'SandPay Demo Store', amount: payment.amount, reference: numericId(payment.id) });
      const payload =
        flow === 'collect'
          ? null
          : flow === 'qr'
            ? { qrcode: `data:image/svg+xml;base64,${Buffer.from(qrSvg(intent)).toString('base64')}` }
            : { default: intent, gpay: appIntent('gpay', intent), phonepe: appIntent('phonepe', intent), paytm: appIntent('paytm', intent), bhim: intent };
      return { action: 'custom', cf_payment_id: numericId(payment.id), channel: method.upi.channel, data: { url: null, payload, content_type: null, method: null }, payment_amount: payment.amount / 100, payment_method: 'upi' };
    }

    // Cards, netbanking, apps, pay later, cardless EMI: the customer finishes on a page.
    const group = method.card ? 'card' : method.netbanking ? 'netbanking' : method.pay_later ? 'paylater' : method.cardless_emi ? 'cardless_emi' : 'app';
    return { action: 'link', cf_payment_id: null, channel: 'link', data: { url: hostedUrl, payload: null, content_type: null, method: 'GET' }, payment_amount: order.amount / 100, payment_method: group };
  });

  app.post<{ Params: { orderId: string } }>('/orders/:orderId/refunds', (request) => {
    const parsed = refundRequest.safeParse(request.body);
    if (!parsed.success) throw invalid(firstIssue(parsed.error));
    const order = findOrder(request.params.orderId);
    if (engine.findRefundByReference('cashfree', parsed.data.refund_id)) throw conflict('refund with same refund_id already exists');
    const payment = engine.listPayments({ orderId: order.id }).find((p) => p.captured);
    if (!payment) throw invalid('refund is allowed only on paid orders', 'refund_not_allowed');
    const refund = engine.createRefund(payment.id, {
      amount: parsed.data.refund_amount,
      receipt: parsed.data.refund_id,
      speed: parsed.data.refund_speed === 'INSTANT' ? 'optimum' : 'normal',
      ...(parsed.data.refund_note && { notes: { note: parsed.data.refund_note } }),
    });
    return serializeRefund(refund, order);
  });

  app.get<{ Params: { orderId: string } }>('/orders/:orderId/refunds', (request) => {
    const order = findOrder(request.params.orderId);
    const paymentIds = new Set(engine.listPayments({ orderId: order.id }).map((p) => p.id));
    return engine.listRefunds().filter((r) => paymentIds.has(r.paymentId)).map((r) => serializeRefund(r, order));
  });

  app.get<{ Params: { orderId: string; refundId: string } }>('/orders/:orderId/refunds/:refundId', (request) => {
    const order = findOrder(request.params.orderId);
    const refund = engine.findRefundByReference('cashfree', request.params.refundId);
    const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
    if (!refund || payment?.orderId !== order.id) throw notFound('refund');
    return serializeRefund(refund, order);
  });

  cashfreeSubscriptionRoutes(app, { engine, publicUrl: options.publicUrl, random: options.random, ...(options.odds && { odds: options.odds }) });
  cashfreeLinkRoutes(app, { engine, publicUrl: options.publicUrl });

  done();
}
