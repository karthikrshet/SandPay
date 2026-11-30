// Builds a Fastify app with only the Stripe provider, plus a form-encoded Stripe client.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { stripeProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.stripe;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  stripe: (method: 'GET' | 'POST', path: string, form?: Record<string, string>, headers?: Record<string, string>) => Promise<LightMyRequestResponse>;
  pay: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(prefix = '/stripe/v1'): Promise<TestApp> {
  const engine = createEngine({ seed: 'stripe-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await stripeProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('st') });
  const stripe: TestApp['stripe'] = (method, path, form, headers = {}) =>
    app.inject({ method, url: `${prefix}${path}`, headers: { authorization: `Bearer ${DEMO.id}`, ...(form && { 'content-type': 'application/x-www-form-urlencoded' }), ...headers }, ...(form && { payload: new URLSearchParams(form).toString() }) });
  const pay: TestApp['pay'] = (url, fields) => app.inject({ method: 'POST', url: new URL(url).pathname, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, stripe, pay };
}
