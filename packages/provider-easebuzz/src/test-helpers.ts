// Builds a Fastify app with only the Easebuzz provider, plus merchant-side helpers.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { apiHash, requestHash } from './hash.ts';
import { easebuzzProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.easebuzz;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  post: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
  initiate: (txnid: string, extra?: Record<string, string>) => Promise<{ status: number; data: string; error_desc?: string }>;
  retrieve: (txnid: string) => Promise<{ status: boolean; msg: Record<string, string> | string }>;
}

export const FIELDS = (txnid: string) => ({ key: DEMO.id, txnid, amount: '499.00', productinfo: 'Course fee', firstname: 'Asha', email: 'asha@example.com', phone: '9876543210', surl: 'http://localhost:3000/ezb/success', furl: 'http://localhost:3000/ezb/failure', udf1: 'batch-7' });

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'easebuzz-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await easebuzzProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('ezb') });
  const post: TestApp['post'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const initiate: TestApp['initiate'] = async (txnid, extra = {}) => {
    const fields = { ...FIELDS(txnid), ...extra };
    return (await post('/payment/initiateLink', { ...fields, hash: requestHash(fields, DEMO.secret) })).json();
  };
  const retrieve: TestApp['retrieve'] = async (txnid) => {
    const f = FIELDS(txnid);
    return (await post('/transaction/v1/retrieve', { key: DEMO.id, txnid, amount: f.amount, email: f.email, phone: f.phone, hash: apiHash([DEMO.id, txnid, f.amount, f.email, f.phone], DEMO.secret) })).json();
  };
  return { app, engine, post, initiate, retrieve };
}

export const hiddenFields = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&')]));
