// Airpay's pay page. Afterwards the browser POSTs the response fields, with ap_SecureHash,
// to the merchant's return URL.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import type { AirpayCredential } from './checksum.ts';
import { findAirpayOrder } from './routes.ts';
import { responseFields } from './serializers.ts';

export interface AirpayHostedOptions {
  engine: Engine;
  credential: (mercid: string) => AirpayCredential | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function airpayHosted(app: FastifyInstance, options: AirpayHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'airpay',
    engine,
    resolve(token) {
      const order = findAirpayOrder(engine, token);
      return order ? { order, reference: token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const c = options.credential(order.meta?.mercid ?? '') ?? { mercid: '', username: '', password: '', secret: '' };
      return sendHtml(reply, autoPostPage(order.meta?.returnUrl ?? '', responseFields(order, payment, c)));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
