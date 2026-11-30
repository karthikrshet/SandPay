// Paytm as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { paytmHosted } from './hosted.ts';
import { paytmRoutes } from './routes.ts';
import { paytmWebhookFormat } from './webhook-format.ts';

export interface PaytmProviderOptions {
  /** MID (id) and 16-byte merchant key (secret) pairs. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function paytmProvider(options: PaytmProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.paytm];
  for (const credential of credentials) assertTestCredential('paytm', credential);
  const keyFor = (mid: string) => credentials.find((c) => c.id === mid)?.secret;
  return {
    name: 'paytm',
    isTestKeyId: (id) => /TEST|STAG/i.test(id),
    async register(app, context) {
      await paytmRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random, publicUrl: context.publicUrl, ...(options.odds && { odds: options.odds }) });
      await paytmHosted(app, { engine: context.engine, keyFor, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => paytmWebhookFormat(context.engine, keyFor),
  };
}
