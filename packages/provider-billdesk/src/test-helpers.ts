// Builds a Fastify app with only the BillDesk provider, plus a JWS client.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { decodeJws, signJws } from './jws.ts';
import { billdeskProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.billdesk;
export const CLIENT = DEMO.extra.clientId;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  call: <T = Record<string, unknown>>(path: string, body: object) => Promise<{ status: number; body: T; raw: LightMyRequestResponse }>;
  form: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'billdesk-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await billdeskProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('bd') });
  const call: TestApp['call'] = async (path, body) => {
    const raw = await app.inject({ method: 'POST', url: `/payments/ve1_2${path}`, payload: signJws({ mercid: DEMO.id, ...body }, CLIENT, DEMO.secret), headers: { 'content-type': 'application/jose', accept: 'application/jose', 'bd-traceid': 'trace1', 'bd-timestamp': '20261130120000' } });
    const decoded = raw.headers['content-type'] === 'application/jose' ? decodeJws(raw.body)?.payload : raw.json<unknown>();
    return { status: raw.statusCode, body: decoded as never, raw };
  };
  const form: TestApp['form'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, call, form };
}

export const hiddenFields = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&')]));
