// Juspay as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { juspayHosted } from './hosted.ts';
import { juspayRoutes } from './routes.ts';
import { juspayWebhookFormat } from './webhook-format.ts';

export interface JuspayProviderOptions {
  /** API key (id), response key (secret), extra.merchantId. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function juspayProvider(options: JuspayProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.juspay];
  for (const credential of credentials) assertTestCredential('juspay', credential);
  const first = credentials[0];
  return {
    name: 'juspay',
    isTestKeyId: (id) => /TEST/i.test(id),
    async register(app, context) {
      await juspayRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await juspayHosted(app, { engine: context.engine, responseKey: first?.secret ?? '', merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => juspayWebhookFormat(context.engine, first?.extra?.merchantId ?? ''),
  };
}
