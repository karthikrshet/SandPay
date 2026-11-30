// PayU's browser and server APIs:
// - POST /_payment: the checkout form (urlencoded, SHA-512 hash) → hosted pay page;
// - POST /merchant/postservice.php?form=2: verify_payment, cancel_refund_transaction and
//   check_action_status, each signed with sha512(key|command|var1|salt).
import formbody from '@fastify/formbody';
import type { Engine, Order } from '@sandpay/core';
import { createMandate, installApiFaults, isSafeRedirectUrl, numericId, rupeesToPaise, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import { sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { commandHash, hashMatches, requestHash } from './hash.ts';
import { errorPage } from './pages.ts';
import { payuRecurringCommand, siSpec } from './recurring.ts';
import { verifyEntry } from './serializers.ts';

export const PAY_PATH = '/_sandpay/pay/payu';

export interface PayuRouteOptions {
  engine: Engine;
  credentials: readonly GatewayCredential[];
  faults: Parameters<typeof installApiFaults>[1]['faults'];
  random: { next(): number };
  publicUrl?: () => string;
  odds?: () => OutcomeOdds | null;
}

type Form = Partial<Record<string, string>>;

const REQUIRED = ['key', 'txnid', 'amount', 'productinfo', 'firstname', 'email', 'phone', 'surl', 'furl', 'hash'] as const;

export async function payuRoutes(app: FastifyInstance, options: PayuRouteOptions): Promise<void> {
  const { engine } = options;
  const credentialFor = (key: string | undefined) => options.credentials.find((c) => c.id === key);
  const refundRequestId = (refundId: string) => numericId(refundId, 9);

  await app.register(async (scope) => {
    await scope.register(formbody, { bodyLimit: 32_768 });

    scope.post<{ Body: Form }>('/_payment', (request, reply) => {
      const form = request.body ?? {};
      const missing = REQUIRED.find((field) => !form[field]);
      if (missing) return sendHtml(reply, errorPage(`Mandatory param ${missing} is missing`), 400);
      const credential = credentialFor(form.key);
      if (!credential) return sendHtml(reply, errorPage('Invalid key'), 400);
      const fields = { key: form.key ?? '', txnid: form.txnid ?? '', amount: form.amount ?? '', productinfo: form.productinfo ?? '', firstname: form.firstname ?? '', email: form.email ?? '', udf1: form.udf1 ?? '', udf2: form.udf2 ?? '', udf3: form.udf3 ?? '', udf4: form.udf4 ?? '', udf5: form.udf5 ?? '' };
      if (!hashMatches(form.hash, requestHash(fields, credential.secret))) return sendHtml(reply, errorPage('Transaction failed due to incorrectly calculated hash parameter.'), 400);
      const amount = rupeesToPaise(form.amount);
      if (amount === null || amount < 100) return sendHtml(reply, errorPage('Invalid amount'), 400);
      if (!/^[\w-]{1,25}$/.test(fields.txnid)) return sendHtml(reply, errorPage('Invalid txnid'), 400);
      if (!isSafeRedirectUrl(form.surl ?? '') || !isSafeRedirectUrl(form.furl ?? '')) return sendHtml(reply, errorPage('Invalid surl or furl'), 400);
      if (engine.findOrderByReference('payu', fields.txnid)) return sendHtml(reply, errorPage('Duplicate transaction ID'), 400);
      const meta: Record<string, string> = { ...fields };
      delete meta.txnid;
      const orderMeta = { ...meta, phone: form.phone ?? '', surl: form.surl ?? '', furl: form.furl ?? '' };
      if (form.si === '1') {
        // Standing instruction: this payment authorises a mandate (its mihpayid is the authpayuid).
        const spec = siSpec(form.si_details, fields.txnid, engine.now());
        if (typeof spec === 'string') return sendHtml(reply, errorPage(spec), 400);
        const mandate = createMandate(engine, 'payu', { ...spec, authAmount: amount, meta: orderMeta });
        return reply.redirect(`${PAY_PATH}/${mandate.id}`, 303);
      }
      const order = engine.createOrder({ amount, receipt: fields.txnid, gateway: 'payu', meta: orderMeta });
      return reply.redirect(`${PAY_PATH}/${order.id}`, 303);
    });

    const postservice = async (service: FastifyInstance) => {
      installApiFaults(service, {
        faults: options.faults,
        random: options.random,
        sendFault: (reply, kind) => void reply.code(kind === 'rate_limit' ? 429 : 500).send({ status: 0, msg: kind === 'rate_limit' ? 'Too many requests' : 'Internal error' }),
      });
      const handler = (form: Form) => {
        const credential = credentialFor(form.key);
        const command = form.command ?? '';
        const var1 = form.var1 ?? '';
        if (!credential) return { status: 0, msg: 'Invalid key' };
        if (!hashMatches(form.hash, commandHash(credential.id, command, var1, credential.secret))) return { status: 0, msg: 'Invalid Hash.' };
        switch (command) {
          case 'verify_payment':
            return verifyPayment(var1.split('|').filter(Boolean));
          case 'cancel_refund_transaction':
            return refund(var1, form.var2 ?? '', form.var3 ?? '');
          case 'check_action_status':
            return actionStatus(var1);
          default:
            return payuRecurringCommand(engine, command, var1, { key: credential.id, publicUrl: options.publicUrl ?? (() => ''), random: options.random, ...(options.odds && { odds: options.odds }) }) ?? { status: 0, msg: `Invalid command ${command}` };
        }
      };
      service.post<{ Body: Form }>('/merchant/postservice.php', (request) => handler(request.body ?? {}));
      service.post<{ Body: Form }>('/merchant/postservice', (request) => handler(request.body ?? {}));
      return Promise.resolve();
    };
    await scope.register(postservice);
  });

  const latestPayment = (order: Order) => engine.listPayments({ orderId: order.id }).find((p) => p.captured) ?? engine.listPayments({ orderId: order.id })[0];

  function verifyPayment(txnids: string[]) {
    const details: Record<string, unknown> = {};
    let found = 0;
    for (const txnid of txnids) {
      const order = engine.findOrderByReference('payu', txnid);
      const payment = order ? latestPayment(order) : undefined;
      if (order && payment) {
        details[txnid] = verifyEntry(order, payment);
        found += 1;
      } else {
        details[txnid] = { mihpayid: 'Not Found', status: 'Not Found' };
      }
    }
    return { status: found > 0 ? 1 : 0, msg: `${found} out of ${txnids.length} Transactions Fetched Successfully`, transaction_details: details };
  }

  function refund(mihpayid: string, token: string, amountText: string) {
    const payment = engine.listPayments().find((p) => p.gateway === 'payu' && numericId(p.id, 11) === mihpayid);
    if (!payment) return { status: 0, msg: 'Invalid payuid', mihpayid };
    if (!/^[\w-]{1,40}$/.test(token)) return { status: 0, msg: 'Invalid token', mihpayid };
    if (engine.findRefundByReference('payu', token)) return { status: 0, msg: 'Token already used', mihpayid };
    const amount = rupeesToPaise(amountText);
    if (amount === null || amount === 0) return { status: 0, msg: 'Invalid amount', mihpayid };
    try {
      const created = engine.createRefund(payment.id, { amount, receipt: token });
      return { status: 1, msg: 'Refund Request Queued', request_id: refundRequestId(created.id), bank_ref_num: null, mihpayid, error_code: 102 };
    } catch (error) {
      return { status: 0, msg: error instanceof Error ? error.message : 'Refund failed', mihpayid, error_code: 105 };
    }
  }

  function actionStatus(requestId: string) {
    const refund = engine.listRefunds().find((r) => refundRequestId(r.id) === requestId);
    const payment = refund ? engine.findPayment(refund.paymentId) : undefined;
    if (!refund || payment?.gateway !== 'payu') return { status: 0, msg: '0 out of 1 Transactions Fetched Successfully', transaction_details: { [requestId]: { status: 'Not Found' } } };
    const status = refund.status === 'processed' ? 'success' : refund.status === 'failed' ? 'failure' : 'queued';
    return {
      status: 1,
      msg: '1 out of 1 Transactions Fetched Successfully',
      transaction_details: { [requestId]: { [requestId]: { request_id: requestId, bank_ref_num: status === 'success' ? numericId(`arn_${refund.id}`, 12) : null, mihpayid: numericId(refund.paymentId, 11), request_type: 'Refund', status, amount: (refund.amount / 100).toFixed(2), action: 'refund', token: refund.receipt } } },
    };
  }
}
