// BillDesk's pay page. Afterwards the browser POSTs transaction_response (a JWS of the
// transaction object) and orderid to the order's ru.
import type { Engine } from '@sandpay/core';
import { autoPostPage, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import { registerHostedCheckout, sendHtml } from '@sandpay/hosted';
import type { FastifyInstance } from 'fastify';
import { signJws } from './jws.ts';
import { clientIdOf, findByBdOrderId } from './routes.ts';
import { serializeTransaction } from './serializers.ts';

export interface BilldeskHostedOptions {
  engine: Engine;
  credential: (mercid: string) => GatewayCredential | undefined;
  merchantName: string;
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

export async function billdeskHosted(app: FastifyInstance, options: BilldeskHostedOptions): Promise<void> {
  const { engine } = options;
  await registerHostedCheckout(app, {
    gateway: 'billdesk',
    engine,
    resolve(token) {
      const order = findByBdOrderId(engine, token);
      return order ? { order, reference: order.receipt ?? token, merchantName: options.merchantName } : null;
    },
    complete({ order, payment, reply }) {
      const mercid = order.meta?.mercid ?? '';
      const credential = options.credential(mercid);
      const token = signJws(serializeTransaction(order, payment, mercid), credential ? clientIdOf(credential) : '', credential?.secret ?? '');
      return sendHtml(reply, autoPostPage(order.meta?.ru ?? '', { transaction_response: token, orderid: order.receipt ?? '' }));
    },
    ...(options.odds && { odds: options.odds }),
    ...(options.random && { random: options.random }),
  });
}
