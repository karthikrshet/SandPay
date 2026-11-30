// CCAvenue's payment page. Afterwards the browser POSTs encResp (and orderNo) to
// redirect_url, or to cancel_url when the customer cancels.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { encrypt, toParams } from './crypto.ts';
import { responseFields, statusOf } from './serializers.ts';

export interface CcavenueHostedOptions {
  engine: Engine;
  keyFor: (accessCode: string) => string | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function ccavenueHosted(app: FastifyInstance, options: CcavenueHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'ccavenue',
    engine,
    resolve(token) {
      const order = engine.findOrder(token);
      return order?.gateway === 'ccavenue' ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const key = options.keyFor(order.meta?.accessCode ?? '') ?? '';
      const target = statusOf(payment) === 'Aborted' && order.meta?.cancel_url ? order.meta.cancel_url : (order.meta?.redirect_url ?? '');
      return sendHtml(reply, autoPostPage(target, { encResp: encrypt(toParams(responseFields(order, payment)), key), orderNo: order.receipt ?? '' }));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
