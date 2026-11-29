// Paytm's payment page. After the attempt the browser POSTs the result params, signed
// with CHECKSUMHASH, to the callbackUrl from initiateTransaction.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { generateSignature } from './checksum.ts';
import { findByToken } from './routes.ts';
import { callbackParams } from './serializers.ts';

export interface PaytmHostedOptions {
  engine: Engine;
  keyFor: (mid: string) => string | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function paytmHosted(app: FastifyInstance, options: PaytmHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'paytm',
    engine,
    resolve(token) {
      const order = findByToken(engine, token);
      return order ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const mid = order.meta?.mid ?? '';
      const callbackUrl = order.meta?.callbackUrl;
      const key = options.keyFor(mid);
      if (!callbackUrl || !key) return sendResultPage(reply, payment);
      const params = callbackParams(order, payment, mid);
      return sendHtml(reply, autoPostPage(callbackUrl, { ...params, CHECKSUMHASH: generateSignature(params, key) }));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
