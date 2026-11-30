// PhonePe as a SandPay provider plug-in.
import type { Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { createTokenStore } from './auth.ts';
import { phonepeHosted } from './hosted.ts';
import { phonepeSubscriptionHosted } from './subscription-hosted.ts';
import { phonepeRoutes } from './routes.ts';
import { phonepeWebhookFormat } from './webhook-format.ts';

export interface PhonePeProviderOptions {
  /** Client credentials the token endpoint accepts. The demo credential when omitted. */
  credentials?: GatewayCredential[];
  /** Shown on the hosted page. */
  merchantName?: string;
  /** Odds for the pay page's "Auto" outcome. */
  odds?: () => OutcomeOdds | null;
}

export function phonepeProvider(options: PhonePeProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.phonepe];
  for (const credential of credentials) assertTestCredential('phonepe', credential);
  const merchantId = credentials[0]?.extra?.merchantId ?? 'SANDPAYTESTMID';
  const tokens = createTokenStore();
  return {
    name: 'phonepe',
    isTestKeyId: (id) => /TEST|SANDBOX|UAT/i.test(id),
    async register(app, context) {
      await phonepeRoutes(app, { engine: context.engine, credentials, tokens, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random, ...(options.odds && { odds: options.odds }) });
      const hosted = { engine: context.engine, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random };
      await phonepeHosted(app, hosted);
      await phonepeSubscriptionHosted(app, hosted);
    },
    webhookFormat: (context) => phonepeWebhookFormat(context.engine, merchantId),
  };
}
