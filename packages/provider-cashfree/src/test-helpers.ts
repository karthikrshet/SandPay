// Builds a Fastify app with only the Cashfree provider, for route tests.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type ApiFaults, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS, type OutcomeOdds } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { cashfreeProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.cashfree;
export const HEADERS = { 'x-client-id': DEMO.id, 'x-client-secret': DEMO.secret, 'x-api-version': '2023-08-01' };

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  faults: ApiFaults;
  api: (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(odds: OutcomeOdds | null = null): Promise<TestApp> {
  const engine = createEngine({ seed: 'cashfree-test', clock: createManualClock(Date.UTC(2026, 10, 29, 10)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const faults: ApiFaults = { ...NO_API_FAULTS };
  const app = Fastify();
  await app.register(hostedAssets);
  await cashfreeProvider({ odds: () => odds }).register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => faults, random: createRandom('cf') });
  const api: TestApp['api'] = (method, url, payload) => app.inject({ method, url: `/pg${url}`, headers: HEADERS, ...(payload !== undefined && { payload: payload as object }) });
  return { app, engine, faults, api };
}

export const orderBody = (orderId: string, extra: object = {}) => ({
  order_id: orderId,
  order_amount: 499.0,
  order_currency: 'INR',
  customer_details: { customer_id: 'cust_42', customer_phone: '9876543210', customer_email: 'k@example.com' },
  order_meta: { return_url: 'http://localhost:3000/cashfree/return?order_id={order_id}', notify_url: 'http://localhost:3000/cashfree/webhook' },
  ...extra,
});
