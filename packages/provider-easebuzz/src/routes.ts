// Easebuzz's APIs, on the same paths as testpay.easebuzz.in / testdashboard.easebuzz.in:
//   POST /payment/initiateLink           → { status: 1, data: access_key }
//   GET  /pay/:access_key                → the pay page
//   POST /transaction/v1/retrieve        → transaction details by txnid
//   POST /transaction/v2/refund          → refund by easebuzz_id
//   POST /refund/v1/retrieve             → refunds of a transaction
import { randomBytes } from 'node:crypto';
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { installApiFaults, isSafeRedirectUrl, rupeesToPaise, type GatewayCredential } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { apiHash, hashMatches, requestHash, UDFS } from './hash.ts';
import { easepayId, responseFields } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/easebuzz';

export interface EasebuzzRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
}

type Form = Partial<Record<string, string>>;
const REQUIRED = ['key', 'txnid', 'amount', 'productinfo', 'firstname', 'phone', 'email', 'surl', 'furl', 'hash'] as const;

export const findByAccessKey = (engine: Engine, accessKey: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'easebuzz' && o.meta?.accessKey === accessKey);

export async function easebuzzRoutes(app: FastifyInstance, options: EasebuzzRouteOptions): Promise<void> {
  const { engine } = options;
  const credentialFor = (key: string | undefined) => options.credentials.find((c) => c.id === key);
  const paymentByEaseId = (id: string) => engine.listPayments().find((p) => p.gateway === 'easebuzz' && easepayId(p) === id);

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 32_768 });
    installApiFaults(scope, { faults: options.faults, random: options.random, sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ status: 0, error_desc: kind === 'rate_limit' ? 'Too many requests' : 'Internal server error' }) });

    scope.post<{ Body: Form }>('/payment/initiateLink', (request, reply) => {
      const form = request.body ?? {};
      const fail = (error_desc: string) => reply.send({ status: 0, error_desc, data: error_desc });
      const missing = REQUIRED.find((field) => !form[field]);
      if (missing) return fail(`Parameter validation failed: ${missing} is required`);
      const credential = credentialFor(form.key);
      if (!credential) return fail('Invalid merchant key');
      const fields = { key: form.key ?? '', txnid: form.txnid ?? '', amount: form.amount ?? '', productinfo: form.productinfo ?? '', firstname: form.firstname ?? '', email: form.email ?? '', ...Object.fromEntries(UDFS.map((u) => [u, form[u] ?? ''])) };
      if (!hashMatches(form.hash, requestHash(fields, credential.secret))) return fail('Hash mismatch: please check your hash calculation');
      const amount = rupeesToPaise(form.amount);
      if (amount === null || amount < 100) return fail('amount should be a number with at most 2 decimals and at least 1.00');
      if (!/^[\w-]{1,40}$/.test(fields.txnid)) return fail('txnid should be alphanumeric');
      if (!/^\d{10}$/.test(form.phone ?? '')) return fail('phone should be 10 digits');
      if (!isSafeRedirectUrl(form.surl ?? '') || !isSafeRedirectUrl(form.furl ?? '')) return fail('surl and furl must be http(s) URLs');
      if (engine.findOrderByReference('easebuzz', fields.txnid)) return fail('Duplicate transaction id');
      const accessKey = randomBytes(32).toString('hex');
      const meta: Record<string, string> = { accessKey, phone: form.phone ?? '', surl: form.surl ?? '', furl: form.furl ?? '' };
      for (const [k, v] of Object.entries(fields)) if (k !== 'txnid' && v) meta[k] = v;
      engine.createOrder({ amount, receipt: fields.txnid, gateway: 'easebuzz', meta });
      return reply.send({ status: 1, data: accessKey });
    });

    scope.get<{ Params: { accessKey: string } }>('/pay/:accessKey', (request, reply) => reply.redirect(`${PAY_PATH}/${encodeURIComponent(request.params.accessKey)}`, 303));

    scope.post<{ Body: Form }>('/transaction/v1/retrieve', (request, reply) => {
      const form = request.body ?? {};
      const credential = credentialFor(form.key);
      if (!credential) return reply.send({ status: false, msg: 'Invalid key' });
      if (!hashMatches(form.hash, apiHash([form.key ?? '', form.txnid ?? '', form.amount ?? '', form.email ?? '', form.phone ?? ''], credential.secret))) return reply.send({ status: false, msg: 'Hash mismatch' });
      const order = engine.findOrderByReference('easebuzz', form.txnid ?? '');
      const payments = order ? engine.listPayments({ orderId: order.id }) : [];
      const payment = payments.find((p) => p.captured) ?? payments[0];
      if (!order || !payment) return reply.send({ status: false, msg: 'Transaction not found' });
      const fields = responseFields(order, payment, credential.secret);
      for (const hidden of ['hash', 'surl', 'furl']) delete fields[hidden];
      return reply.send({ status: true, msg: fields });
    });

    scope.post<{ Body: Form }>('/transaction/v2/refund', (request, reply) => {
      const form = request.body ?? {};
      const credential = credentialFor(form.key);
      if (!credential) return reply.send({ status: false, reason: 'Invalid key' });
      const fieldsHashed = [form.key ?? '', form.merchant_refund_id ?? '', form.easebuzz_id ?? '', form.refund_amount ?? ''];
      if (!hashMatches(form.hash, apiHash(fieldsHashed, credential.secret))) return reply.send({ status: false, reason: 'Hash mismatch' });
      const payment = paymentByEaseId(form.easebuzz_id ?? '');
      if (!payment) return reply.send({ status: false, reason: 'Invalid easebuzz_id' });
      if (!/^[\w-]{1,40}$/.test(form.merchant_refund_id ?? '')) return reply.send({ status: false, reason: 'merchant_refund_id is required' });
      if (engine.findRefundByReference('easebuzz', form.merchant_refund_id ?? '')) return reply.send({ status: false, reason: 'Duplicate merchant_refund_id' });
      const amount = rupeesToPaise(form.refund_amount);
      if (amount === null || amount === 0) return reply.send({ status: false, reason: 'Invalid refund_amount' });
      try {
        const refund = engine.createRefund(payment.id, { amount, receipt: form.merchant_refund_id ?? '' });
        return reply.send({ status: true, reason: null, easebuzz_id: form.easebuzz_id, refund_id: `R${refund.id.slice(5)}`, refund_amount: amount / 100 });
      } catch (error) {
        return reply.send({ status: false, reason: error instanceof Error ? error.message : 'Refund failed' });
      }
    });

    scope.post<{ Body: Form }>('/refund/v1/retrieve', (request, reply) => {
      const form = request.body ?? {};
      const credential = credentialFor(form.key);
      if (!credential) return reply.send({ status: false, message: 'Invalid key' });
      if (!hashMatches(form.hash, apiHash([form.key ?? '', form.easebuzz_id ?? ''], credential.secret))) return reply.send({ status: false, message: 'Hash mismatch' });
      const payment = paymentByEaseId(form.easebuzz_id ?? '');
      if (!payment) return reply.send({ status: false, message: 'Invalid easebuzz_id' });
      const refunds = engine.listRefunds({ paymentId: payment.id }).map((r) => ({
        refund_id: `R${r.id.slice(5)}`,
        merchant_refund_id: r.receipt,
        refund_status: r.status === 'processed' ? 'refunded' : r.status === 'failed' ? 'failed' : 'accepted',
        refund_amount: r.amount / 100,
      }));
      return reply.send({ status: true, easebuzz_id: form.easebuzz_id, refunds });
    });
  });
}
