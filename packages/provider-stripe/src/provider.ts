// Stripe as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { stripeHosted } from './hosted.ts';
import { PAY_PATH, stripeRoutes } from './routes.ts';
import { stripeWebhookFormat } from './webhook-format.ts';

export interface StripeProviderOptions {
  /** Secret API key (id, sk_test_…) and webhook signing secret (secret, whsec_…). */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function stripeProvider(options: StripeProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.stripe];
  for (const credential of credentials) assertTestCredential('stripe', credential);
  return {
    name: 'stripe',
    isTestKeyId: (id) => /^(sk|rk|pk)_test_/.test(id),
    async register(app, context) {
      await stripeRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await stripeHosted(app, { engine: context.engine, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => stripeWebhookFormat(context.engine, (id) => `${context.publicUrl()}${PAY_PATH}/${id}`, credentials[0]?.secret ?? ''),
  };
}
