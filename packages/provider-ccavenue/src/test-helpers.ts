// Builds a Fastify app with only the CCAvenue provider, plus merchant-side helpers.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type ApiFaults, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { decrypt, encrypt, fromParams, toParams } from './crypto.ts';
import { ccavenueProvider } from './provider.ts';

export const DEMO = DEMO_CREDENTIALS.ccavenue;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  post: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
  /** Starts a checkout and returns the pay page path. */
  checkout: (orderId: string, extra?: Record<string, string>) => Promise<LightMyRequestResponse>;
  api: (command: string, body: object) => Promise<Record<string, unknown>>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'ccavenue-test', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const faults: ApiFaults = { ...NO_API_FAULTS };
  const app = Fastify();
  await app.register(hostedAssets);
  await ccavenueProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => faults, random: createRandom('cc') });
  const post: TestApp['post'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const checkout: TestApp['checkout'] = (orderId, extra = {}) => {
    const data = { merchant_id: DEMO.extra.merchantId, order_id: orderId, currency: 'INR', amount: '1500.00', redirect_url: 'http://localhost:3000/ccavenue/response', cancel_url: 'http://localhost:3000/ccavenue/cancel', language: 'EN', billing_name: 'Asha', merchant_param1: 'cart-7', ...extra };
    return post('/transaction/transaction.do?command=initiateTransaction', { encRequest: encrypt(toParams(data), DEMO.secret), access_code: DEMO.id });
  };
  const api: TestApp['api'] = async (command, body) => {
    const res = await post('/apis/servlet/DoWebTrans', { enc_request: encrypt(JSON.stringify(body), DEMO.secret), access_code: DEMO.id, command, request_type: 'JSON', response_type: 'JSON', version: '1.2' });
    const params = fromParams(res.body);
    return params.status === '0' ? (JSON.parse(decrypt(params.enc_response ?? '', DEMO.secret)) as Record<string, unknown>) : { failed: params.enc_response, code: params.enc_error_code };
  };
  return { app, engine, post, checkout, api };
}

export const hiddenFields = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
export const responseOf = (html: string): Record<string, string> => fromParams(decrypt(hiddenFields(html).encResp ?? '', DEMO.secret));
