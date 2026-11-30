// Paytm's JSON APIs (head.signature over JSON.stringify(body)) and the browser entry
// point. Paths match securegw-stage.paytm.in, so only the host changes:
//   POST /theia/api/v1/initiateTransaction?mid=&orderId=
//   GET|POST /theia/api/v1/showPaymentPage?mid=&orderId=   (txnToken)
//   POST /v3/order/status · POST /refund/apply · POST /v2/refund/status
import { randomBytes } from 'node:crypto';
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { applyStatusChaos, installApiFaults, isSafeRedirectUrl, rupeesToPaise, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { generateSignature, verifySignature } from './checksum.ts';
import { paytmRecurringRoutes } from './recurring.ts';
import { refundStatusBody, statusBody, txnId } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/paytm';

export interface PaytmRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
  publicUrl?: () => string;
  odds?: () => OutcomeOdds | null;
}

interface Signed<B> {
  head?: { signature?: string; tokenType?: string; channelId?: string };
  body?: B;
}

type ResultInfo = { resultStatus: string; resultCode: string; resultMsg: string };
const fail = (resultCode: string, resultMsg: string, resultStatus = 'F'): { resultInfo: ResultInfo } => ({ resultInfo: { resultStatus, resultCode, resultMsg } });

export const findByToken = (engine: Engine, token: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'paytm' && o.meta?.txnToken === token);

export async function paytmRoutes(app: FastifyInstance, options: PaytmRouteOptions): Promise<void> {
  const { engine } = options;
  const credentialFor = (mid: string | undefined) => options.credentials.find((c) => c.id === mid);

  /** Signs a response body with the MID's key, as Paytm does in head.signature. */
  const respond = (reply: FastifyReply, mid: string | undefined, body: object, status = 200) => {
    const key = credentialFor(mid)?.secret;
    const head = { responseTimestamp: String(engine.clock.now()), version: 'v1', ...(key && { signature: generateSignature(JSON.stringify(body), key) }) };
    return reply.code(status).send({ head, body });
  };

  /** Checks head.signature over JSON.stringify(body) for the body's mid. */
  const verified = <B extends { mid?: string }>(request: Signed<B>): { ok: true; body: B; credential: GatewayCredential } | { ok: false; error: { resultInfo: ResultInfo } } => {
    const body = request.body;
    if (!body || typeof body !== 'object') return { ok: false, error: fail('501', 'System Error') };
    const credential = credentialFor(body.mid);
    if (!credential) return { ok: false, error: fail('2006', 'Mid is invalid') };
    if (!verifySignature(JSON.stringify(body), credential.secret, request.head?.signature)) return { ok: false, error: fail('2005', 'Checksum provided is invalid') };
    return { ok: true, body, credential };
  };

  await app.register(async (scope) => {
    await scope.register(formbody);
    installApiFaults(scope, {
      faults: options.faults,
      random: options.random,
      sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ head: { version: 'v1' }, body: fail(kind === 'rate_limit' ? '1006' : '501', kind === 'rate_limit' ? 'Too many requests' : 'System Error') }),
    });

    interface InitiateBody {
      requestType?: string;
      mid?: string;
      orderId?: string;
      websiteName?: string;
      callbackUrl?: string;
      txnAmount?: { value?: string; currency?: string };
      userInfo?: { custId?: string; mobile?: string; email?: string };
    }

    scope.post<{ Querystring: { mid?: string; orderId?: string }; Body: Signed<InitiateBody> }>('/theia/api/v1/initiateTransaction', (request, reply) => {
      const check = verified(request.body ?? {});
      if (!check.ok) return respond(reply, request.query.mid, check.error);
      const { body } = check;
      if (request.query.mid !== body.mid || request.query.orderId !== body.orderId) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      if (body.requestType !== 'Payment') return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      if (!body.orderId || !/^[\w@.-]{1,50}$/.test(body.orderId)) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      if (!body.userInfo?.custId) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      const amount = rupeesToPaise(body.txnAmount?.value);
      if (amount === null || amount < 100 || (body.txnAmount?.currency ?? 'INR') !== 'INR') return respond(reply, body.mid, fail('1009', 'Invalid txn amount'));
      if (body.callbackUrl && !isSafeRedirectUrl(body.callbackUrl)) return respond(reply, body.mid, fail('1007', 'Invalid callbackUrl'));
      if (engine.findOrderByReference('paytm', body.orderId)) return respond(reply, body.mid, fail('325', 'Duplicate Order Id'));
      const txnToken = randomBytes(24).toString('hex');
      engine.createOrder({
        amount,
        receipt: body.orderId,
        gateway: 'paytm',
        meta: { txnToken, mid: check.credential.id, custId: body.userInfo.custId, ...(body.callbackUrl && { callbackUrl: body.callbackUrl }), ...(body.websiteName && { website: body.websiteName }) },
      });
      return respond(reply, body.mid, { resultInfo: { resultStatus: 'S', resultCode: '0000', resultMsg: 'Success' }, txnToken, isPromoCodeValid: false, authenticated: false });
    });

    // The JS checkout (or a form post) opens the payment page with mid, orderId and txnToken.
    const showPage = (query: { mid?: string; orderId?: string }, token: string | undefined, reply: FastifyReply) => {
      const order = token ? findByToken(engine, token) : undefined;
      if (!order || order.receipt !== query.orderId || order.meta?.mid !== query.mid) return reply.code(400).type('text/plain').send('Invalid txnToken');
      return reply.redirect(`${PAY_PATH}/${token}`, 303);
    };
    scope.get<{ Querystring: { mid?: string; orderId?: string; txnToken?: string } }>('/theia/api/v1/showPaymentPage', (request, reply) => showPage(request.query, request.query.txnToken, reply));
    scope.post<{ Querystring: { mid?: string; orderId?: string }; Body: { txnToken?: string; mid?: string; orderId?: string } }>('/theia/api/v1/showPaymentPage', (request, reply) =>
      showPage({ mid: request.query.mid ?? request.body?.mid, orderId: request.query.orderId ?? request.body?.orderId }, request.body?.txnToken, reply),
    );

    scope.post<{ Body: Signed<{ mid?: string; orderId?: string }> }>('/v3/order/status', (request, reply) => {
      const check = verified(request.body ?? {});
      if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
      const order = engine.findOrderByReference('paytm', check.body.orderId ?? '');
      if (!order || order.meta?.mid !== check.body.mid) return respond(reply, check.body.mid, fail('334', 'Invalid Order Id.', 'TXN_FAILURE'));
      if (applyStatusChaos(order, reply, { sendTimeout: (r) => void respond(r, check.body.mid, fail('501', 'System Error', 'PENDING'), 504) })) return reply;
      const payments = engine.listPayments({ orderId: order.id });
      return respond(reply, check.body.mid, statusBody(order, payments.find((p) => p.captured) ?? payments[0], check.body.mid ?? ''));
    });

    interface RefundBody {
      mid?: string;
      txnType?: string;
      orderId?: string;
      txnId?: string;
      refId?: string;
      refundAmount?: string;
    }

    scope.post<{ Body: Signed<RefundBody> }>('/refund/apply', (request, reply) => {
      const check = verified(request.body ?? {});
      if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
      const { body } = check;
      const order = engine.findOrderByReference('paytm', body.orderId ?? '');
      const payment = order ? engine.listPayments({ orderId: order.id }).find((p) => txnId(p) === body.txnId) : undefined;
      if (body.txnType !== 'REFUND') return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      if (!order || !payment) return respond(reply, body.mid, fail('334', 'Invalid Order Id.', 'TXN_FAILURE'));
      if (!body.refId || !/^[\w-]{1,50}$/.test(body.refId)) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
      if (engine.findRefundByReference('paytm', body.refId)) return respond(reply, body.mid, fail('617', 'Refund Already Raised (If merchant repeated their request within the 10 minutes)', 'TXN_FAILURE'));
      const amount = rupeesToPaise(body.refundAmount);
      if (amount === null || amount === 0) return respond(reply, body.mid, fail('619', 'Invalid refund amount', 'TXN_FAILURE'));
      try {
        const refund = engine.createRefund(payment.id, { amount, receipt: body.refId });
        const rest = refundStatusBody(refund, order, payment, body.mid ?? '');
        return respond(reply, body.mid, { txnTimestamp: rest.txnTimestamp, orderId: order.receipt, mid: body.mid, refId: body.refId, resultInfo: { resultStatus: 'PENDING', resultCode: '601', resultMsg: 'Refund request was raised for this transaction. But it is pending state' }, refundId: rest.refundId, txnId: body.txnId, refundAmount: rest.refundAmount });
      } catch (error) {
        return respond(reply, body.mid, fail('617', error instanceof Error ? error.message : 'Refund failed', 'TXN_FAILURE'));
      }
    });

    scope.post<{ Body: Signed<{ mid?: string; orderId?: string; refId?: string }> }>('/v2/refund/status', (request, reply) => {
      const check = verified(request.body ?? {});
      if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
      const refund = engine.findRefundByReference('paytm', check.body.refId ?? '');
      const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
      const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
      if (!refund || !payment || !order || order.receipt !== check.body.orderId) return respond(reply, check.body.mid, fail('631', 'Record not found', 'TXN_FAILURE'));
      return respond(reply, check.body.mid, refundStatusBody(refund, order, payment, check.body.mid ?? ''));
    });

    paytmRecurringRoutes(scope, { engine, publicUrl: options.publicUrl ?? (() => ''), random: options.random, ...(options.odds && { odds: options.odds }), verified, respond, fail });
  });
}
