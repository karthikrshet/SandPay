// PayU as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { payuHosted, payuInvoiceHosted } from './hosted.ts';
import { payuRoutes } from './routes.ts';
import { payuWebhookFormat } from './webhook-format.ts';

export interface PayuProviderOptions {
  /** Merchant key (id) and salt (secret) pairs. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function payuProvider(options: PayuProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.payu];
  for (const credential of credentials) assertTestCredential('payu', credential);
  const salt = (key: string) => credentials.find((c) => c.id === key)?.secret;
  return {
    name: 'payu',
    isTestKeyId: (id) => !/^prod/i.test(id),
    async register(app, context) {
      await payuRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random, publicUrl: context.publicUrl, ...(options.odds && { odds: options.odds }) });
      const hosted = { engine: context.engine, salt, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random };
      await payuHosted(app, hosted);
      await payuInvoiceHosted(app, hosted);
    },
    webhookFormat: (context) => payuWebhookFormat(context.engine, salt),
  };
}
