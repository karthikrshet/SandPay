// Builds a Fastify app with only the Juspay provider.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { juspayProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.juspay;
export const AUTH = { authorization: `Basic ${Buffer.from(`${DEMO.id}:`).toString('base64')}`, 'x-merchantid': DEMO.extra.merchantId };

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  api: (method: 'GET' | 'POST', url: string, payload?: object) => Promise<LightMyRequestResponse>;
  session: (orderId: string, extra?: object) => Promise<{ payment_links: { web: string }; id: string }>;
  pay: (web: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'juspay-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await juspayProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('jp') });
  const api: TestApp['api'] = (method, url, payload) => app.inject({ method, url: `/juspay${url}`, headers: AUTH, ...(payload && { payload }) });
  const session: TestApp['session'] = async (orderId, extra = {}) => (await api('POST', '/session', { order_id: orderId, amount: '1.00', customer_id: 'cust_1', customer_email: 'a@x.in', payment_page_client_id: 'sandpay', action: 'paymentPage', return_url: 'http://localhost:3000/juspay/return', ...extra })).json();
  const pay: TestApp['pay'] = (web, fields) => app.inject({ method: 'POST', url: new URL(web).pathname, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, api, session, pay };
}
