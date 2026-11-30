// Builds a Fastify app with only the PhonePe provider, for route tests.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type ApiFaults, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { phonepeProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.phonepe;
export const SANDBOX = '/apis/pg-sandbox';

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  faults: ApiFaults;
  token: () => Promise<string>;
  api: (method: 'GET' | 'POST', url: string, payload?: unknown, token?: string) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'phonepe-test', clock: createManualClock(Date.UTC(2026, 10, 29, 10)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const faults: ApiFaults = { ...NO_API_FAULTS };
  const app = Fastify();
  await app.register(hostedAssets);
  const provider = phonepeProvider();
  await provider.register(app, { engine, keys: [], accountId: 'acc_test', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => faults, random: createRandom('pp') });
  let cached: string | null = null;
  let expiresAt = 0;
  // Refreshes like a real client once time travel passes expires_at.
  const token = async () => {
    if (cached && engine.now() < expiresAt) return cached;
    const res = await app.inject({
      method: 'POST',
      url: `${SANDBOX}/v1/oauth/token`,
      payload: new URLSearchParams({ client_id: DEMO.id, client_secret: DEMO.secret, client_version: '1', grant_type: 'client_credentials' }).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    const body = res.json<{ access_token: string; expires_at: number }>();
    cached = body.access_token;
    expiresAt = body.expires_at;
    return cached;
  };
  const api: TestApp['api'] = async (method, url, payload, explicit) =>
    app.inject({ method, url: `${SANDBOX}${url}`, ...(payload !== undefined && { payload: payload as object }), headers: { authorization: `O-Bearer ${explicit ?? (await token())}` } });
  return { app, engine, faults, token, api };
}

export const payBody = (merchantOrderId: string, amount = 10_000, extra: object = {}) => ({
  merchantOrderId,
  amount,
  paymentFlow: { type: 'PG_CHECKOUT', message: 'Order #1', merchantUrls: { redirectUrl: 'http://localhost:3000/phonepe/return' } },
  ...extra,
});
