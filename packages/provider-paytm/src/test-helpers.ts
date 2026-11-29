// Builds a Fastify app with only the Paytm provider, plus a signed-request helper.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type ApiFaults, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { generateSignature } from './checksum.ts';
import { paytmProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.paytm;
export const MID = DEMO.id;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  faults: ApiFaults;
  signed: (url: string, body: object, signature?: string) => Promise<LightMyRequestResponse>;
  initiate: (orderId: string, extra?: object) => Promise<string>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'paytm-test', clock: createManualClock(Date.UTC(2026, 10, 29, 10)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const faults: ApiFaults = { ...NO_API_FAULTS };
  const app = Fastify();
  await app.register(hostedAssets);
  await paytmProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => faults, random: createRandom('paytm') });
  const signed: TestApp['signed'] = (url, body, signature) => app.inject({ method: 'POST', url, payload: { body, head: { signature: signature ?? generateSignature(JSON.stringify(body), DEMO.secret) } } });
  const initiate: TestApp['initiate'] = async (orderId, extra = {}) => {
    const body = { requestType: 'Payment', mid: MID, websiteName: 'WEBSTAGING', orderId, callbackUrl: 'http://localhost:3000/paytm/callback', txnAmount: { value: '1.00', currency: 'INR' }, userInfo: { custId: 'CUST_1' }, ...extra };
    const res = await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=${orderId}`, body);
    return res.json<{ body: { txnToken: string } }>().body.txnToken;
  };
  return { app, engine, faults, signed, initiate };
}
