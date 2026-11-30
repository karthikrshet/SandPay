// Easebuzz's pay page. Afterwards the browser POSTs the fields (with the reverse hash) to
// surl on success or furl otherwise.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { findByAccessKey } from './routes.ts';
import { requestOf, responseFields, statusOf } from './serializers.ts';

export interface EasebuzzHostedOptions {
  engine: Engine;
  salt: (key: string) => string | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function easebuzzHosted(app: FastifyInstance, options: EasebuzzHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'easebuzz',
    engine,
    resolve(token) {
      const order = findByAccessKey(engine, token);
      return order ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const request = requestOf(order);
      const fields = responseFields(order, payment, options.salt(request.key ?? '') ?? '');
      delete fields.surl;
      delete fields.furl;
      return sendHtml(reply, autoPostPage(statusOf(payment) === 'success' ? (request.surl ?? '') : (request.furl ?? ''), fields));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
