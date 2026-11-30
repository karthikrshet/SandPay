// CCAvenue's browser entry and server API, on the same paths as test.ccavenue.com and
// apitest.ccavenue.com:
//   POST /transaction/transaction.do?command=initiateTransaction  (encRequest, access_code)
//   POST /apis/servlet/DoWebTrans  (enc_request, command=orderStatusTracker|refundOrder)
import formbody from '@fastify/formbody';
import type { Engine } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, type GatewayCredential } from '@sandpay/gateway-kit';
import { sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { encrypt, fromParams, tryDecrypt } from './crypto.ts';
import { orderStatusBody, trackingId } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/ccavenue';

export interface CcavenueRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

type Form = Partial<Record<string, string>>;

const errorPage = (reason: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Error · CCAvenue sandbox · SandPay</title>
<link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"></head>
<body><header class="sp-test">TEST MODE · SandPay CCAvenue emulator · no real money moves</header>
<main class="sp-card"><div class="sp-status sp-status-fail" aria-hidden="true">!</div><h1>Error</h1><p class="sp-muted" data-testid="error">${reason.replace(/[<>&"]/g, '')}</p></main></body></html>`;

const KEPT = ['billing_name', 'billing_email', 'billing_tel', 'billing_address', 'billing_city', 'billing_country', 'merchant_param1', 'merchant_param2', 'merchant_param3', 'merchant_param4', 'merchant_param5', 'language'];

export async function ccavenueRoutes(app: FastifyInstance, options: CcavenueRouteOptions): Promise<void> {
  const { engine } = options;
  const credentialFor = (accessCode: string | undefined) => options.credentials.find((c) => c.id === accessCode);

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 65_536 });

    scope.post<{ Querystring: { command?: string }; Body: Form }>('/transaction/transaction.do', (request, reply) => {
      if (request.query.command !== 'initiateTransaction') return sendHtml(reply, errorPage('Invalid command'), 400);
      const credential = credentialFor(request.body?.access_code);
      if (!credential) return sendHtml(reply, errorPage('Invalid access code (10002)'), 400);
      const plain = tryDecrypt(request.body?.encRequest, credential.secret);
      if (plain === null) return sendHtml(reply, errorPage('Merchant authentication failed: encRequest could not be decrypted with your working key (10001)'), 400);
      const data = fromParams(plain);
      if (data.merchant_id !== credential.extra?.merchantId) return sendHtml(reply, errorPage('Invalid merchant id (10003)'), 400);
      const amount = rupeesToPaise(data.amount);
      if (!data.order_id || !/^[\w-]{1,30}$/.test(data.order_id)) return sendHtml(reply, errorPage('Invalid order id'), 400);
      if (amount === null || amount < 100) return sendHtml(reply, errorPage('Invalid amount'), 400);
      if (!data.redirect_url || !isSafeRedirectUrl(data.redirect_url) || (data.cancel_url && !isSafeRedirectUrl(data.cancel_url))) return sendHtml(reply, errorPage('Invalid redirect_url or cancel_url'), 400);
      if (engine.findOrderByReference('ccavenue', data.order_id)) return sendHtml(reply, errorPage('Duplicate order id'), 400);
      const meta: Record<string, string> = { accessCode: credential.id, redirect_url: data.redirect_url, ...(data.cancel_url && { cancel_url: data.cancel_url }) };
      for (const field of KEPT) if (data[field]) meta[field] = data[field] ?? '';
      const order = engine.createOrder({ amount, currency: data.currency ?? 'INR', receipt: data.order_id, gateway: 'ccavenue', meta });
      return reply.redirect(`${PAY_PATH}/${order.id}`, 303);
    });

    await scope.register((api, _opts, done) => {
      installApiFaults(api, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).type('text/plain').send('status=1&enc_response=&enc_error_code=51419') });
      api.post<{ Body: Form }>('/apis/servlet/DoWebTrans', (request, reply) => {
        const form = request.body ?? {};
        const credential = credentialFor(form.access_code);
        const respond = (body: object, status = 0) => reply.type('text/plain').send(`status=${status}&enc_response=${credential ? encrypt(JSON.stringify(body), credential.secret) : ''}&enc_error_code=`);
        if (!credential) return reply.type('text/plain').send('status=1&enc_response=Access_code: Invalid Parameter&enc_error_code=51407');
        if (form.request_type !== 'JSON' || form.response_type !== 'JSON') return reply.type('text/plain').send('status=1&enc_response=request_type and response_type must be JSON&enc_error_code=51419');
        const plain = tryDecrypt(form.enc_request, credential.secret);
        let request_: Record<string, string | number>;
        try {
          request_ = plain === null ? {} : (JSON.parse(plain) as Record<string, string | number>);
        } catch {
          request_ = {};
        }
        if (plain === null) return reply.type('text/plain').send('status=1&enc_response=Decryption failed&enc_error_code=51401');

        const orderFor = () => {
          const byNo = request_.order_no ? engine.findOrderByReference('ccavenue', String(request_.order_no)) : undefined;
          if (byNo) return byNo;
          const ref = String(request_.reference_no ?? '');
          const payment = engine.listPayments().find((p) => p.gateway === 'ccavenue' && trackingId(p) === ref);
          return payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
        };

        switch (form.command) {
          case 'orderStatusTracker': {
            const order = orderFor();
            if (!order) return respond({ status: 1, error_desc: 'No record found', error_code: '51313' });
            const payments = engine.listPayments({ orderId: order.id });
            return respond(orderStatusBody(order, payments.find((p) => p.captured) ?? payments[0]));
          }
          case 'refundOrder': {
            const ref = String(request_.reference_no ?? '');
            const payment = engine.listPayments().find((p) => p.gateway === 'ccavenue' && trackingId(p) === ref);
            const amount = rupeesToPaise(request_.refund_amount);
            const refundRef = String(request_.refund_ref_no ?? '');
            if (!payment) return respond({ refund_status: 1, reason: 'Invalid reference number', error_code: '51308' });
            if (!/^[\w-]{1,30}$/.test(refundRef)) return respond({ refund_status: 1, reason: 'refund_ref_no is required', error_code: '51419' });
            if (engine.findRefundByReference('ccavenue', refundRef)) return respond({ refund_status: 1, reason: 'Duplicate refund_ref_no', error_code: '51326' });
            if (amount === null || amount === 0) return respond({ refund_status: 1, reason: 'Invalid refund amount', error_code: '51318' });
            try {
              engine.createRefund(payment.id, { amount, receipt: refundRef });
              return respond({ refund_status: 0, reason: '', error_code: '' });
            } catch (error) {
              return respond({ refund_status: 1, reason: error instanceof Error ? error.message : 'Refund failed', error_code: '51318' });
            }
          }
          case 'getRefundDetails': {
            const ref = String(request_.reference_no ?? '');
            const payment = engine.listPayments().find((p) => p.gateway === 'ccavenue' && trackingId(p) === ref);
            if (!payment) return respond({ status: 1, error_desc: 'Invalid reference number', error_code: '51308' });
            const refunds = engine.listRefunds({ paymentId: payment.id }).map((r) => ({
              refund_ref_no: r.receipt,
              refund_amt: r.amount / 100,
              refund_status: r.status === 'processed' ? 'Processed' : r.status === 'failed' ? 'Failed' : 'Pending',
            }));
            return respond({ reference_no: ref, refund_Details: refunds, status: 0, error_code: '' });
          }
          default:
            return reply.type('text/plain').send(`status=1&enc_response=Invalid command ${String(form.command ?? '')}&enc_error_code=51419`);
        }
      });
      done();
    });
  });
}
