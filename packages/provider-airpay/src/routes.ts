// Airpay's APIs (approximate), on paths modelled on payments.airpay.co.in:
//   POST /pay/index.php       → browser form with privatekey and checksum; opens the pay page
//   POST /order/verify.php    → transaction status as XML
//   POST /order/refund.php    → refund a transaction (JSON)
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { checksum, hashMatches, privateKey, type AirpayCredential } from './checksum.ts';
import { apRefundId, apTransactionId, verifyXml } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/airpay';
type Form = Partial<Record<string, string>>;
const REQUIRED = ['mercid', 'orderid', 'amount', 'buyerEmail', 'buyerPhone', 'buyerFirstName', 'buyerLastName', 'privatekey', 'checksum'] as const;

export const toAirpay = (c: GatewayCredential): AirpayCredential => ({ mercid: c.id, secret: c.secret, username: c.extra?.username ?? '', password: c.extra?.password ?? '' });

export interface AirpayRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

export const findAirpayOrder = (engine: Engine, orderid: string): Order | undefined => engine.findOrderByReference('airpay', orderid);

export async function airpayRoutes(app: FastifyInstance, options: AirpayRouteOptions): Promise<void> {
  const { engine } = options;
  const now = () => Math.floor(engine.clock.now() / 1000);

  // Finds the merchant and checks privatekey and checksum over the given fields.
  const authorize = (form: Form, parts: readonly string[]): AirpayCredential | string => {
    const found = options.credentials.find((c) => c.id === form.mercid);
    if (!found) return 'Invalid merchant id';
    const c = toAirpay(found);
    if (!hashMatches(form.privatekey, privateKey(c))) return 'Invalid private key';
    // Accept the neighbouring IST dates too, so clients near midnight (or time travel) still verify.
    if (![-86_400, 0, 86_400].some((offset) => hashMatches(form.checksum, checksum(c, parts, now() + offset)))) return 'Checksum mismatch';
    return c;
  };
  const failJson = (reply: FastifyReply, message: string) => reply.code(400).send({ success: 'false', message });

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 32_768 });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ success: 'false', message: kind === 'rate_limit' ? 'Too many requests' : 'Internal server error' }) });

    scope.post<{ Body: Form }>('/pay/index.php', (request, reply) => {
      const form = request.body ?? {};
      const missing = REQUIRED.find((f) => !form[f]);
      if (missing) return failJson(reply, `${missing} is required`);
      const c = authorize(form, [form.buyerEmail ?? '', form.buyerFirstName ?? '', form.buyerLastName ?? '', form.amount ?? '', form.orderid ?? '']);
      if (typeof c === 'string') return failJson(reply, c);
      const orderid = form.orderid ?? '';
      if (!/^[\w-]{1,25}$/.test(orderid)) return failJson(reply, 'orderid must be alphanumeric, up to 25 characters');
      const amount = rupeesToPaise(form.amount);
      if (amount === null || amount < 100) return failJson(reply, 'amount must be in rupees with two decimals, at least 1.00');
      if (form.currency && form.currency !== '356') return failJson(reply, 'currency must be 356');
      const returnUrl = form.returnUrl ?? options.credentials.find((x) => x.id === c.mercid)?.extra?.returnUrl ?? '';
      if (!isSafeRedirectUrl(returnUrl)) return failJson(reply, 'returnUrl must be an http(s) URL (set it per request or in the credential)');
      if (findAirpayOrder(engine, orderid)) return failJson(reply, 'Duplicate orderid');
      engine.createOrder({ amount, receipt: orderid, gateway: 'airpay', meta: { mercid: c.mercid, returnUrl, email: form.buyerEmail ?? '', phone: form.buyerPhone ?? '', ...(form.customvar && { customvar: form.customvar }) } });
      return reply.redirect(`${PAY_PATH}/${encodeURIComponent(orderid)}`, 303);
    });

    scope.post<{ Body: Form }>('/order/verify.php', (request, reply) => {
      const form = request.body ?? {};
      const c = authorize(form, [form.mercid ?? '', form.merchant_txnId ?? '']);
      if (typeof c === 'string') return failJson(reply, c);
      const order = findAirpayOrder(engine, form.merchant_txnId ?? '');
      const payments = order ? engine.listPayments({ orderId: order.id }) : [];
      const payment = payments.find((p) => p.captured) ?? payments[0];
      return reply.header('content-type', 'application/xml; charset=utf-8').send(verifyXml(order, payment, payment ? engine.listRefunds({ paymentId: payment.id }) : [], c));
    });

    scope.post<{ Body: Form }>('/order/refund.php', (request, reply) => {
      const form = request.body ?? {};
      const c = authorize(form, [form.mercid ?? '', form.ap_transactionid ?? '', form.amount ?? '']);
      if (typeof c === 'string') return failJson(reply, c);
      const payment = engine.listPayments().find((p) => p.gateway === 'airpay' && apTransactionId(p) === form.ap_transactionid);
      if (!payment?.captured) return failJson(reply, 'Transaction not found or not successful');
      const ref = form.merchant_refund_id ?? '';
      if (ref && engine.findRefundByReference('airpay', ref)) return failJson(reply, 'Duplicate merchant_refund_id');
      const amount = rupeesToPaise(form.amount);
      if (amount === null || amount === 0) return failJson(reply, 'amount must be in rupees');
      try {
        const refund = engine.createRefund(payment.id, { amount, ...(ref && { receipt: ref }) });
        return reply.send({ success: 'true', transactions: [{ ap_transactionid: form.ap_transactionid, refund_id: apRefundId(refund), merchant_refund_id: ref || null, amount: form.amount, success: 'true', message: 'Refund Initiated' }] });
      } catch (error) {
        return failJson(reply, error instanceof Error ? error.message : 'Refund failed');
      }
    });
  });
}
