// Builds a Fastify app with only the Plural provider.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { pinelabsProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.pinelabs;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  api: (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => Promise<LightMyRequestResponse>;
  checkout: (ref: string, extra?: object) => Promise<{ order_id: string; redirect_url: string }>;
  pay: (redirectUrl: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'plural-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await pinelabsProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('pl') });
  const token = (await app.inject({ method: 'POST', url: '/api/auth/v1/token', payload: { client_id: DEMO.id, client_secret: DEMO.secret, grant_type: 'client_credentials' } })).json<{ access_token: string }>().access_token;
  const api: TestApp['api'] = (method, url, payload) => app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token}` }, ...(payload && { payload }) });
  const checkout: TestApp['checkout'] = async (ref, extra = {}) => (await api('POST', '/checkout/v1/orders', { merchant_order_reference: ref, order_amount: { value: 50_000, currency: 'INR' }, callback_url: 'http://localhost:3000/plural/callback', purchase_details: { customer: { email_id: 'a@x.in', mobile_number: '9999999999' } }, ...extra })).json();
  const pay: TestApp['pay'] = (redirectUrl, fields) => app.inject({ method: 'POST', url: new URL(redirectUrl).pathname, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, api, checkout, pay };
}
