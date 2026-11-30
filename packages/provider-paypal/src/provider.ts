// PayPal as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { paypalHosted } from './hosted.ts';
import { paypalRoutes } from './routes.ts';
import { paypalWebhookFormat } from './webhook-format.ts';

export interface PaypalProviderOptions {
  /** REST app client id (id), secret, and extra.webhookId for signature verification. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function paypalProvider(options: PaypalProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.paypal];
  for (const credential of credentials) assertTestCredential('paypal', credential);
  const first = credentials[0];
  return {
    name: 'paypal',
    isTestKeyId: (id) => /sandbox|test/i.test(id),
    async register(app, context) {
      await paypalRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await paypalHosted(app, { engine: context.engine, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => paypalWebhookFormat(context.engine, context.publicUrl, first?.extra?.webhookId ?? '', first?.secret ?? ''),
  };
}
