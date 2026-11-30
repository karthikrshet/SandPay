// Instamojo as a SandPay provider plug-in.
import type { Order, Payment, Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { instamojoHosted } from './hosted.ts';
import { instamojoRoutes } from './routes.ts';
import { instamojoWebhookFormat } from './webhook-format.ts';

export interface InstamojoProviderOptions {
  /** OAuth client id (id) and secret, with extra.salt for webhook MACs. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function instamojoProvider(options: InstamojoProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.instamojo];
  for (const credential of credentials) assertTestCredential('instamojo', credential);
  const salt = credentials[0]?.extra?.salt ?? credentials[0]?.secret ?? '';
  return {
    name: 'instamojo',
    isTestKeyId: (id) => /test/i.test(id),
    async register(app, context) {
      await instamojoRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await instamojoHosted(app, { engine: context.engine, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => instamojoWebhookFormat(context.engine, salt, context.publicUrl),
    // The request's own `webhook` URL gets its payment webhooks.
    callbackTargets(event, context) {
      const data = event.data as { order?: Order; payment?: Payment };
      const orderId = data.order?.id ?? data.payment?.orderId;
      const order = orderId ? context.engine.findOrder(orderId) : undefined;
      const url = order?.gateway === 'instamojo' ? order.meta?.webhook : undefined;
      return url ? [{ id: `webhook_${url}`, url, secret: salt, gateway: 'instamojo' }] : [];
    },
  };
}
