// Airpay as a SandPay provider plug-in (approximate API shapes; see docs/gateways/airpay.md).
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { airpayHosted } from './hosted.ts';
import { airpayRoutes, toAirpay } from './routes.ts';
import { airpayWebhookFormat } from './webhook-format.ts';

export interface AirpayProviderOptions {
  /** mercid (id), secret, extra.username, extra.password, optional extra.returnUrl. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function airpayProvider(options: AirpayProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.airpay];
  for (const credential of credentials) assertTestCredential('airpay', credential);
  const credential = (mercid: string) => {
    const found = credentials.find((c) => c.id === mercid);
    return found ? toAirpay(found) : undefined;
  };
  return {
    name: 'airpay',
    isTestKeyId: (id) => /test/i.test(id),
    async register(app, context) {
      await airpayRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random });
      await airpayHosted(app, { engine: context.engine, credential, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => airpayWebhookFormat(context.engine, credential),
  };
}
