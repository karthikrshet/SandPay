// Builds a Fastify app with only the PayU provider, plus helpers that sign forms like a merchant.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type ApiFaults, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { commandHash, requestHash } from './hash.ts';
import { payuProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.payu;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  faults: ApiFaults;
  post: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
  command: (command: string, var1: string, extra?: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'payu-test', clock: createManualClock(Date.UTC(2026, 10, 29, 10)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const faults: ApiFaults = { ...NO_API_FAULTS };
  const app = Fastify();
  await app.register(hostedAssets);
  await payuProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => faults, random: createRandom('payu') });
  const post: TestApp['post'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const command: TestApp['command'] = (name, var1, extra = {}) => post('/merchant/postservice.php?form=2', { key: DEMO.id, command: name, var1, hash: commandHash(DEMO.id, name, var1, DEMO.secret), ...extra });
  return { app, engine, faults, post, command };
}

export function paymentForm(txnid: string, overrides: Record<string, string> = {}): Record<string, string> {
  const fields = { key: DEMO.id, txnid, amount: '10.00', productinfo: 'SandPay T-shirt', firstname: 'Karthik', email: 'k@example.com', phone: '9876543210', udf1: 'cart-7', surl: 'http://localhost:3000/payu/success', furl: 'http://localhost:3000/payu/failure', ...overrides };
  return { ...fields, hash: requestHash(fields, DEMO.secret) };
}
