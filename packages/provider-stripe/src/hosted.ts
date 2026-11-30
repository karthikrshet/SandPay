// The page behind a Checkout Session url or a PaymentIntent's redirect_to_url. Afterwards:
//   Checkout Session → success_url ({CHECKOUT_SESSION_ID} filled in), or cancel_url on failure
//   PaymentIntent    → return_url?payment_intent=…&payment_intent_client_secret=…&redirect_status=…
import type { Engine } from '@sandpay/core';
import type { OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { findStripeOrder } from './routes.ts';
import { clientSecret, intentStatus, paymentIntentId, sessionId } from './serializers.ts';

export interface StripeHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function stripeHosted(app: FastifyInstance, options: StripeHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'stripe',
    engine,
    resolve(token) {
      const order = findStripeOrder(engine, token);
      if (!order || order.meta?.canceled || !order.meta?.confirmed) return null;
      if (intentStatus(order, engine.listPayments({ orderId: order.id })) === 'succeeded') return null;
      return { order, reference: order.receipt ?? token, merchantName: options.merchantName };
    },
    complete({ order, payment, reply }) {
      const succeeded = payment.captured;
      if (order.meta?.kind === 'session') {
        const target = succeeded ? order.meta.success_url : order.meta.cancel_url;
        return target ? redirectTo(reply, target.replace('{CHECKOUT_SESSION_ID}', sessionId(order))) : sendResultPage(reply, payment);
      }
      const target = order.meta?.return_url;
      if (!target) return sendResultPage(reply, payment);
      const url = new URL(target);
      url.searchParams.set('payment_intent', paymentIntentId(order));
      url.searchParams.set('payment_intent_client_secret', clientSecret(order));
      url.searchParams.set('redirect_status', succeeded ? 'succeeded' : payment.status === 'failed' ? 'failed' : 'pending');
      return redirectTo(reply, url.toString());
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
