// Easebuzz as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { easebuzzHosted } from './hosted.ts';
import { easebuzzRoutes } from './routes.ts';
import { easebuzzWebhookFormat } from './webhook-format.ts';

export interface EasebuzzProviderOptions {
  /** Merchant key (id) and salt (secret). */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function easebuzzProvider(options: EasebuzzProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.easebuzz];
  for (const credential of credentials) assertTestCredential('easebuzz', credential);
  const salt = (key: string) => credentials.find((c) => c.id === key)?.secret;
  return {
    name: 'easebuzz',
    isTestKeyId: (id) => /TEST/i.test(id),
    async register(app, context) {
      await easebuzzRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random });
      await easebuzzHosted(app, { engine: context.engine, salt, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => easebuzzWebhookFormat(context.engine, salt),
  };
}
