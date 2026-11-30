// Cashfree as a SandPay provider plug-in.
import type { Order, Payment, Provider } from '@sandpay/core';
import { assertTestCredential, DEMO_CREDENTIALS, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { cashfreeHosted } from './hosted.ts';
import { cashfreeRecurringHosted } from './recurring-hosted.ts';
import { cashfreeRoutes } from './routes.ts';
import { cashfreeWebhookFormat } from './webhook-format.ts';

export interface CashfreeProviderOptions {
  credentials?: GatewayCredential[];
  merchantName?: string;
  odds?: () => OutcomeOdds | null;
}

export function cashfreeProvider(options: CashfreeProviderOptions = {}): Provider<FastifyInstance> {
  const credentials = options.credentials ?? [DEMO_CREDENTIALS.cashfree];
  for (const credential of credentials) assertTestCredential('cashfree', credential);
  const signingSecret = credentials[0]?.secret ?? '';
  return {
    name: 'cashfree',
    isTestKeyId: (id) => id.startsWith('TEST'),
    async register(app, context) {
      await app.register(cashfreeRoutes, { prefix: '/pg', engine: context.engine, credentials, publicUrl: context.publicUrl, faults: context.apiFaults, random: context.random, ...(options.odds && { odds: options.odds }) });
      const hosted = { engine: context.engine, merchantName: options.merchantName ?? 'SandPay Demo Store', ...(options.odds && { odds: options.odds }), random: context.random };
      await cashfreeHosted(app, hosted);
      await cashfreeRecurringHosted(app, hosted);
    },
    webhookFormat: (context) => cashfreeWebhookFormat(context.engine, context.publicUrl),
    // notify_url on the order gets every webhook for it, signed with the app's secret key.
    callbackTargets(event, context) {
      const data = event.data as { order?: Order; payment?: Payment };
      const orderId = data.order?.id ?? data.payment?.orderId;
      const order = orderId ? context.engine.findOrder(orderId) : undefined;
      const url = order?.gateway === 'cashfree' ? order.meta?.notifyUrl : undefined;
      return url ? [{ id: `notify_${url}`, url, secret: signingSecret, gateway: 'cashfree' }] : [];
    },
  };
}
