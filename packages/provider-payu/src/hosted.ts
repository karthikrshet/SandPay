// PayU's hosted payment page. After the attempt the customer's browser POSTs the result
// fields (with the reverse hash) to surl on success or furl otherwise, as PayU does.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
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
      return order?.gateway === 'payu' ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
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
