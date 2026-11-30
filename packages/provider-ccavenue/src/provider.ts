// CCAvenue as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { ccavenueHosted } from './hosted.ts';
import { ccavenueRoutes } from './routes.ts';
import { ccavenueWebhookFormat } from './webhook-format.ts';

export interface CcavenueProviderOptions {
  /** Access code (id), working key (secret) and extra.merchantId. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function ccavenueProvider(options: CcavenueProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.ccavenue];
  for (const credential of credentials) assertTestCredential('ccavenue', credential);
  const keyFor = (accessCode: string) => credentials.find((c) => c.id === accessCode)?.secret;
  return {
    name: 'ccavenue',
    isTestKeyId: (id) => /TEST/i.test(id),
    async register(app, context) {
      await ccavenueRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random });
      await ccavenueHosted(app, { engine: context.engine, keyFor, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => ccavenueWebhookFormat(context.engine, keyFor),
  };
}
