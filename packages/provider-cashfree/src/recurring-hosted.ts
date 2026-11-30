// Pages for Cashfree subscription authorisation and payment links. Both return the
// customer to the saved return_url (with {order_id} filled in for links).
import type { Engine } from '@sandpay/core';
import { isPayableLink, mandateState, type OutcomeOdds } from '@sandpay/gateway-kit';
import { redirectTo, registerHostedCheckout, sendResultPage } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { returnUrlFor } from './hosted.ts';
import { findByLinkToken, LINK_PATH } from './links.ts';
import { findBySubscriptionSession, MANDATE_PATH } from './subscriptions.ts';

export interface RecurringHostedOptions {
  engine: Engine;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function cashfreeRecurringHosted(app: FastifyInstance, options: RecurringHostedOptions): Promise<void> {
  const { engine } = options;
  const shared = { gateway: 'cashfree' as const, engine, ...(options.odds && { odds: options.odds }), ...(options.random && { random: options.random }) };
  await registerHostedCheckout(app, {
    ...shared,
    basePath: MANDATE_PATH,
    resolve(session) {
      const mandate = findBySubscriptionSession(engine, session);
      const state = mandate ? mandateState(engine, mandate) : null;
      return mandate && (state === 'pending' || state === 'failed') ? { order: mandate, reference: `Mandate ${mandate.receipt ?? ''}`, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.returnUrl;
      return target ? redirectTo(reply, returnUrlFor(target, order.receipt ?? '')) : sendResultPage(reply, payment);
    },
  });
  await registerHostedCheckout(app, {
    ...shared,
    basePath: LINK_PATH,
    resolve(token) {
      const link = findByLinkToken(engine, token);
      return link && isPayableLink(engine, link) ? { order: link, reference: link.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const target = order.meta?.returnUrl;
      return target ? redirectTo(reply, returnUrlFor(target, order.receipt ?? '')) : sendResultPage(reply, payment);
    },
  });
}
