// Zaakpay (MobiKwik) as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { zaakpayHosted } from './hosted.ts';
import { zaakpayRoutes } from './routes.ts';
import { zaakpayWebhookFormat } from './webhook-format.ts';

export interface ZaakpayProviderOptions {
  /** merchantIdentifier (id) and secret key. */
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function zaakpayProvider(options: ZaakpayProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.zaakpay];
  for (const credential of credentials) assertTestCredential('zaakpay', credential);
  const secret = (id: string) => credentials.find((c) => c.id === id)?.secret;
  return {
    name: 'zaakpay',
    isTestKeyId: (id) => /test/i.test(id),
    async register(app, context) {
      await zaakpayRoutes(app, { engine: context.engine, credentials, faults: context.apiFaults, random: context.random });
      await zaakpayHosted(app, { engine: context.engine, secret, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random });
    },
    webhookFormat: (context) => zaakpayWebhookFormat(context.engine, secret),
  };
}
