// Builds a Fastify app with only the PayPal provider, plus a JSON client with a token.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { paypalProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.paypal;

export interface Link { href: string; rel: string }
export interface PaypalOrder { id: string; status: string; links: Link[]; purchase_units: { payments?: { captures: { id: string; status: string }[] } }[] }

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  api: (method: 'GET' | 'POST', url: string, payload?: object, headers?: Record<string, string>) => Promise<LightMyRequestResponse>;
  createOrder: (ref: string, value?: string) => Promise<PaypalOrder>;
  approve: (order: PaypalOrder, outcome: string) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'paypal-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await paypalProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('pp') });
  const token = (await app.inject({ method: 'POST', url: '/v1/oauth2/token', headers: { authorization: `Basic ${Buffer.from(`${DEMO.id}:${DEMO.secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'grant_type=client_credentials' })).json<{ access_token: string }>().access_token;
  const api: TestApp['api'] = (method, url, payload, headers = {}) => app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...headers }, ...(payload && { payload }) });
  const createOrder: TestApp['createOrder'] = async (ref, value = '25.00') =>
    (await api('POST', '/v2/checkout/orders', { intent: 'CAPTURE', purchase_units: [{ reference_id: ref, amount: { currency_code: 'USD', value }, custom_id: 'cust-1' }], payment_source: { paypal: { experience_context: { return_url: 'http://localhost:3000/paypal/return', cancel_url: 'http://localhost:3000/paypal/cancel' } } } })).json();
  const approve: TestApp['approve'] = (order, outcome) => {
    const link = order.links.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href ?? '';
    return app.inject({ method: 'POST', url: new URL(link).pathname, payload: `method=wallet&wallet=paypal&outcome=${outcome}`, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  };
  return { app, engine, api, createOrder, approve };
}
