// PayU's hosted payment page. After the attempt the customer's browser POSTs the result
// fields (with the reverse hash) to surl on success or furl otherwise, as PayU does.
import type { Engine } from '@sandpay/core';
import { autoPostPage, isPayableLink, mandateState, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { LINK_PATH } from './recurring.ts';
import { requestOf, responseFields, statusOf } from './serializers.ts';

export interface PayuHostedOptions {
  engine: Engine;
  salt: (key: string) => string | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function payuHosted(app: FastifyInstance, options: PayuHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'payu',
    engine,
    resolve(token) {
      const order = engine.findOrder(token);
      if (order?.gateway !== 'payu') return null;
      // Invoices have their own page, debits are merchant-initiated, mandates authorise once.
      const kind = order.meta?.kind;
      if (kind === 'link' || kind === 'mandate_debit') return null;
      if (kind === 'mandate' && !['pending', 'failed'].includes(mandateState(engine, order))) return null;
      return { order, reference: order.receipt ?? token, merchantName: options.merchantName };
    },
    complete({ order, payment, reply }) {
      const request = requestOf(order);
      const fields = responseFields(order, payment, options.salt(request.key) ?? '');
      const target = statusOf(payment) === 'success' ? request.surl : request.furl;
      return sendHtml(reply, autoPostPage(target, fields, 'Returning to the merchant'));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}

/** The invoice (payment link) page; PayU shows its own result page afterwards. */
export async function payuInvoiceHosted(app: FastifyInstance, options: PayuHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'payu',
    engine,
    basePath: LINK_PATH,
    resolve(token) {
      const order = engine.findOrder(token);
      return order?.gateway === 'payu' && order.meta?.kind === 'link' && isPayableLink(engine, order) ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete: ({ payment, reply }) => sendResultPage(reply, payment),
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
