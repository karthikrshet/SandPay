// Builds a Fastify app with only the Airpay provider, plus merchant-side helpers.
import { createEngine, createManualClock, createRandom, NO_API_FAULTS, type Engine } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { hostedAssets } from '@sandpay/hosted';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { checksum, privateKey } from './checksum.ts';
import { airpayProvider } from './provider.ts';
import { toAirpay } from './routes.ts';

export const DEMO = toAirpay(DEMO_CREDENTIALS.airpay);
export const NOW = Date.UTC(2026, 10, 30, 6) / 1000;

export interface TestApp {
  app: FastifyInstance;
  engine: Engine;
  post: (url: string, fields: Record<string, string>) => Promise<LightMyRequestResponse>;
  pay: (orderid: string, extra?: Record<string, string>) => Promise<LightMyRequestResponse>;
  verify: (orderid: string) => Promise<string>;
  refund: (apTxnId: string, amount: string, ref: string) => Promise<LightMyRequestResponse>;
}

export async function buildTestApp(): Promise<TestApp> {
  const engine = createEngine({ seed: 'airpay-test', clock: createManualClock(NOW * 1000), config: { refundDelaySeconds: { normal: 5, optimum: 1 } } });
  const app = Fastify();
  await app.register(hostedAssets);
  await airpayProvider().register(app, { engine, keys: [], accountId: 'acc', publicUrl: () => 'http://localhost:4010', allowedOrigins: [], apiFaults: () => NO_API_FAULTS, random: createRandom('ap') });
  const post: TestApp['post'] = (url, fields) => app.inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const at = () => Math.floor(engine.clock.now() / 1000);
  const pay: TestApp['pay'] = (orderid, extra = {}) => {
    const f = { mercid: DEMO.mercid, orderid, amount: '499.00', currency: '356', isocurrency: 'INR', buyerEmail: 'asha@example.com', buyerPhone: '9876543210', buyerFirstName: 'Asha', buyerLastName: 'Rao', returnUrl: 'http://localhost:3000/airpay/return', ...extra };
    return post('/pay/index.php', { ...f, privatekey: privateKey(DEMO), checksum: checksum(DEMO, [f.buyerEmail, f.buyerFirstName, f.buyerLastName, f.amount, f.orderid], at()) });
  };
  const verify: TestApp['verify'] = async (orderid) => (await post('/order/verify.php', { mercid: DEMO.mercid, merchant_txnId: orderid, privatekey: privateKey(DEMO), checksum: checksum(DEMO, [DEMO.mercid, orderid], at()) })).body;
  const refund: TestApp['refund'] = (apTxnId, amount, ref) => post('/order/refund.php', { mercid: DEMO.mercid, ap_transactionid: apTxnId, amount, merchant_refund_id: ref, privatekey: privateKey(DEMO), checksum: checksum(DEMO, [DEMO.mercid, apTxnId, amount], at()) });
  return { app, engine, post, pay, verify, refund };
}

export const hiddenFields = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&')]));
export const xmlField = (xml: string, name: string): string | undefined => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
