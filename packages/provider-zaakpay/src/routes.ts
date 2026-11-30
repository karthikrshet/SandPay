// Zaakpay's APIs, on the same paths as zaakstaging.zaakpay.com:
//   POST /api/paymentTransact/V8   → form post from the browser; opens the pay page
//   POST /checkTxn?v=5             → data (JSON) + checksum → order status
//   POST /updateTxn                → data (JSON) + checksum → full (14) or partial (22) refund
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { checksumMatches, dataChecksum, fieldsChecksum } from './checksum.ts';
import { orderDetail, RESPONSE } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/zaakpay';
type Form = Partial<Record<string, string>>;
const REQUIRED = ['merchantIdentifier', 'orderId', 'amount', 'buyerEmail', 'currency', 'returnUrl', 'checksum'] as const;
export const UPDATE_FULL_REFUND = 14;
export const UPDATE_PARTIAL_REFUND = 22;

export interface ZaakpayRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

export const findZaakpayOrder = (engine: Engine, orderId: string): Order | undefined => engine.findOrderByReference('zaakpay', orderId);

interface DataBody {
  merchantIdentifier?: string;
  mode?: string | number;
  orderDetail?: { orderId?: string; amount?: string | number };
  updateDesired?: string | number;
  updateReason?: string;
  merchantRefId?: string;
}

export async function zaakpayRoutes(app: FastifyInstance, options: ZaakpayRouteOptions): Promise<void> {
  const { engine } = options;
  const credentialFor = (id: string | undefined) => options.credentials.find((c) => c.id === id);
  const failPage = (reply: FastifyReply, code: string, description: string) => reply.code(400).send({ responseCode: code, responseDescription: description });

  // Reads `data` + `checksum` (form or JSON body) and checks the merchant and checksum.
  const signedData = (body: Form): { data: DataBody; credential: GatewayCredential } | { error: { responseCode: string; responseDescription: string } } => {
    let data: DataBody;
    try {
      data = JSON.parse(body.data ?? '') as DataBody;
    } catch {
      return { error: { responseCode: '180', responseDescription: 'data must be a JSON string' } };
    }
    const credential = credentialFor(data.merchantIdentifier);
    if (!credential) return { error: { responseCode: '110', responseDescription: 'Merchant identifier is invalid' } };
    if (!checksumMatches(body.checksum, dataChecksum(body.data ?? '', credential.secret))) return { error: { responseCode: '180', responseDescription: 'Checksum mismatch' } };
    return { data, credential };
  };

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 32_768 });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ responseCode: '999', responseDescription: kind === 'rate_limit' ? 'Too many requests' : 'Internal server error' }) });

    scope.post<{ Body: Form }>('/api/paymentTransact/V8', (request, reply) => {
      const form = request.body ?? {};
      const missing = REQUIRED.find((field) => !form[field]);
      if (missing) return failPage(reply, '180', `Mandatory parameter ${missing} is missing`);
      const credential = credentialFor(form.merchantIdentifier);
      if (!credential) return failPage(reply, '110', 'Merchant identifier is invalid');
      if (!checksumMatches(form.checksum, fieldsChecksum(form, credential.secret))) return failPage(reply, '180', 'Checksum mismatch');
      const orderId = form.orderId ?? '';
      if (!/^[\w-]{1,20}$/.test(orderId)) return failPage(reply, '180', 'orderId must be alphanumeric, up to 20 characters');
      if (!/^\d+$/.test(form.amount ?? '') || Number(form.amount) < 100) return failPage(reply, '180', 'amount must be in paise, at least 100');
      if (form.currency !== 'INR') return failPage(reply, '180', 'Only INR is supported');
      if (!isSafeRedirectUrl(form.returnUrl ?? '')) return failPage(reply, '180', 'returnUrl must be an http(s) URL');
      if (findZaakpayOrder(engine, orderId)) return failPage(reply, '108', 'Duplicate orderId');
      engine.createOrder({
        amount: Number(form.amount),
        receipt: orderId,
        gateway: 'zaakpay',
        meta: { merchantIdentifier: credential.id, returnUrl: form.returnUrl ?? '', email: form.buyerEmail ?? '', ...(form.productDescription && { productDescription: form.productDescription }), ...(form.buyerPhoneNumber && { phone: form.buyerPhoneNumber }) },
      });
      return reply.redirect(`${PAY_PATH}/${encodeURIComponent(orderId)}`, 303);
    });

    scope.post<{ Body: Form }>('/checkTxn', (request, reply) => {
      const checked = signedData(request.body ?? {});
      if ('error' in checked) return reply.send(checked.error);
      const order = findZaakpayOrder(engine, checked.data.orderDetail?.orderId ?? '');
      if (!order) return reply.send({ merchantIdentifier: checked.credential.id, version: '5', orders: [{ orderDetail: { orderId: checked.data.orderDetail?.orderId }, responseCode: '183', responseDescription: 'Order not found' }] });
      const payments = engine.listPayments({ orderId: order.id });
      const payment = payments.find((p) => p.captured) ?? payments[0];
      const refunds = payment ? engine.listRefunds({ paymentId: payment.id }) : [];
      return reply.send({ merchantIdentifier: checked.credential.id, version: '5', orders: [orderDetail(order, payment, refunds)] });
    });

    scope.post<{ Body: Form }>('/updateTxn', (request, reply) => {
      const checked = signedData(request.body ?? {});
      if ('error' in checked) return reply.send(checked.error);
      const { data, credential } = checked;
      const respond = (code: string, description: string, extra: object = {}) => reply.send({ merchantIdentifier: credential.id, orderId: data.orderDetail?.orderId, responseCode: code, responseDescription: description, ...extra });
      const order = findZaakpayOrder(engine, data.orderDetail?.orderId ?? '');
      if (!order) return respond('183', 'Order not found');
      const desired = Number(data.updateDesired);
      if (desired !== UPDATE_FULL_REFUND && desired !== UPDATE_PARTIAL_REFUND) return respond('180', 'updateDesired must be 14 (full refund) or 22 (partial refund)');
      const refId = data.merchantRefId ?? '';
      if (!/^[\w-]{1,40}$/.test(refId)) return respond('180', 'merchantRefId is required');
      if (engine.findRefundByReference('zaakpay', refId)) return respond('180', 'Duplicate merchantRefId');
      const payment = engine.listPayments({ orderId: order.id }).find((p) => p.captured);
      if (!payment) return respond('184', 'Only successful transactions can be refunded');
      const amount = desired === UPDATE_FULL_REFUND ? undefined : Number(data.orderDetail?.amount);
      if (amount !== undefined && (!Number.isSafeInteger(amount) || amount <= 0)) return respond('180', 'orderDetail.amount must be a positive integer in paise');
      try {
        const refund = engine.createRefund(payment.id, { ...(amount !== undefined && { amount }), receipt: refId, ...(data.updateReason && { notes: { reason: data.updateReason } }) });
        return respond(RESPONSE.refundInitiated.code, RESPONSE.refundInitiated.description, { merchantRefId: refId, refundAmount: String(refund.amount) });
      } catch (error) {
        return respond('184', error instanceof Error ? error.message : 'Refund failed');
      }
    });
  });
}
