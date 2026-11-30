// Builds a Fastify app with only the Instamojo provider.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { instamojoProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.instamojo;
export const BASE = 'http://localhost:4010';

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  api: (method: 'GET' | 'POST', url: string, payload?: object) => Promise<LightMyRequestResponse>;
  createRequest: (extra?: object) => Promise<{ id: string; longurl: string }>;
  pay: (requestId: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'instamojo-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await instamojoProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => BASE, allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('mojo') });
  const token = (await app.inject({ method: 'POST', url: '/oauth2/token/', payload: new URLSearchParams({ grant_type: 'client_credentials', client_id: DEMO.id, client_secret: DEMO.secret }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } })).json<{ access_token: string }>().access_token;
  const api: TestApp['api'] = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload && { payload }) });
  const createRequest: TestApp['createRequest'] = async (extra = {}) => (await api('POST', '/v2/payment_requests/', { amount: '499', purpose: 'Workshop seat', buyer_name: 'Asha', email: 'asha@example.com', phone: '9876543210', redirect_url: 'http://localhost:3000/mojo/return', ...extra })).json();
  const pay: TestApp['pay'] = (requestId, fields) => app.inject({ method: 'POST', url: `/_sandpay/pay/instamojo/${requestId}`, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, api, createRequest, pay };
}
