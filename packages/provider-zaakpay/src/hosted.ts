// Zaakpay's pay page. Afterwards the browser POSTs the checksummed response to returnUrl.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { findZaakpayOrder } from './routes.ts';
import { responseFields } from './serializers.ts';

export interface ZaakpayHostedOptions {
  engine: Engine;
  secret: (merchantIdentifier: string) => string | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function zaakpayHosted(app: FastifyInstance, options: ZaakpayHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'zaakpay',
    engine,
    resolve(token) {
      const order = findZaakpayOrder(engine, token);
      return order ? { order, reference: token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const mid = order.meta?.merchantIdentifier ?? '';
      return sendHtml(reply, autoPostPage(order.meta?.returnUrl ?? '', responseFields(order, payment, mid, options.secret(mid) ?? '')));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
