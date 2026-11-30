// Pine Labs Plural as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { pinelabsHosted } from './hosted.ts';
import { pinelabsRoutes } from './routes.ts';
import { pinelabsWebhookFormat } from './webhook-format.ts';

export interface PinelabsProviderOptions {
  /** OAuth client id (id) and secret, extra.merchantId. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function pinelabsProvider(options: PinelabsProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.pinelabs];
  for (const credential of credentials) assertTestCredential('pinelabs', credential);
  const first = credentials[0];
  return {
    name: 'pinelabs',
    isTestKeyId: (id) => /test|uat/i.test(id),
    async register(app, context) {
      await pinelabsRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await pinelabsHosted(app, { engine: context.engine, secret: first?.secret ?? '', merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => pinelabsWebhookFormat(context.engine, first?.extra?.merchantId ?? ''),
  };
}
