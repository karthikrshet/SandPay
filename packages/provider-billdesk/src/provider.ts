// BillDesk (v1.2 JOSE/HMAC) as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { billdeskHosted } from './hosted.ts';
import { billdeskRoutes } from './routes.ts';
import { billdeskWebhookFormat } from './webhook-format.ts';

export interface BilldeskProviderOptions {
  /** mercid (id), HMAC secret and extra.clientId. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function billdeskProvider(options: BilldeskProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.billdesk];
  for (const credential of credentials) assertTestCredential('billdesk', credential);
  const credential = (mercid: string) => credentials.find((c) => c.id === mercid);
  return {
    name: 'billdesk',
    isTestKeyId: (id) => /uat|test/i.test(id),
    async register(app, context) {
      await billdeskRoutes(app, { engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random });
      await billdeskHosted(app, { engine: context.engine, credential, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => billdeskWebhookFormat(context.engine, credential),
  };
}
