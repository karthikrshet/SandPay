// Builds a Fastify app with only the Zaakpay provider, plus merchant-side helpers.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { dataChecksum, fieldsChecksum } from './checksum.ts';
import { zaakpayProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.zaakpay;

export const FIELDS = (orderId: string) => ({ merchantIdentifier: DEMO.id, orderId, amount: '49900', currency: 'INR', buyerEmail: 'asha@example.com', productDescription: 'Course fee', returnUrl: 'http://localhost:3000/zaakpay/return' });

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  post: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
  transact: (orderId: string, extra?: Record<string, string>) => Promise<LightMyRequestResponse>;
  signed: (url: string, data: object) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'zaakpay-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await zaakpayProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('zp') });
  const post: TestApp['post'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const transact: TestApp['transact'] = (orderId, extra = {}) => {
    const fields = { ...FIELDS(orderId), ...extra };
    return post('/api/paymentTransact/V8', { ...fields, checksum: fieldsChecksum(fields, DEMO.secret) });
  };
  const signed: TestApp['signed'] = (url, data) => {
    const json = JSON.stringify({ merchantIdentifier: DEMO.id, ...data });
    return post(url, { data: json, checksum: dataChecksum(json, DEMO.secret) });
  };
  return { app, engine, post, transact, signed };
}

export const hiddenFields = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&')]));
