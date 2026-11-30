// Plural's hosted checkout page. Afterwards the customer returns to callback_url with
// order_id, status and a hex HMAC-SHA256 signature.
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { findPluralOrder } from './routes.ts';
import { orderStatus, pluralOrderId } from './serializers.ts';
import { callbackSignature } from './signing.ts';

export interface PinelabsHostedOptions {
  engine: Engine;
  secret: string;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function pinelabsHosted(app: FastifyInstance, options: PinelabsHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'pinelabs',
    engine,
    resolve(token) {
      const order = findPluralOrder(engine, token);
      if (!order || order.meta?.cancelled) return null;
      return { order, reference: order.receipt ?? token, merchantName: options.merchantName };
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.callback_url;
      if (!target) return sendResultPage(reply, payment);
      const id = pluralOrderId(order);
      const status = orderStatus(order, engine.listPayments({ orderId: order.id }));
      const url = new URL(target);
      url.searchParams.set('order_id', id);
      url.searchParams.set('status', status);
      url.searchParams.set('signature', callbackSignature(id, status, options.secret));
      return redirectTo(reply, url.toString());
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
