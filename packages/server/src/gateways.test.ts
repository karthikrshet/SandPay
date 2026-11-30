// The server with every gateway: one engine, one dashboard, five wire formats. Webhooks
// are captured with an injected sender, so each gateway's signature can be verified.
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { verifyWebhookSignature as verifyCashfree } from '@sandpay/provider-cashfree';
import { responseHash } from '@sandpay/provider-payu';
import { verifySignature as verifyPaytm } from '@sandpay/provider-paytm';
import { verifyCallback as verifyPhonePe } from '@sandpay/provider-phonepe';
import type { SendRequest } from '@sandpay/webhooks';
import { afterEach, describe, expect, it } from 'vitest';
import { createSandPay, type SandPay } from './app.ts';
import { AVAILABLE_GATEWAYS } from './gateways.ts';
import type { SandPayConfig } from './config.ts';

let sandpay: SandPay | null = null;
afterEach(async () => {
  await sandpay?.close();
  sandpay = null;
});

const form = (fields: Record<string, string>) => ({ payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

async function start(overrides: Partial<SandPayConfig> = {}) {
  const sent: SendRequest[] = [];
  sandpay = await createSandPay(
    {
      seed: 'gateways',
      refundDelaySeconds: 0,
      webhooks: [
        { url: 'http://localhost:3000/razorpay', secret: 'rzp_secret' },
        { url: 'http://localhost:3000/phonepe', secret: 'merchant:callback-pass', gateway: 'phonepe' },
        { url: 'http://localhost:3000/payu', secret: 'unused', gateway: 'payu' },
        { url: 'http://localhost:3000/paytm', secret: 'unused', gateway: 'paytm' },
      ],
      ...overrides,
    },
    { send: (request) => (sent.push(request), Promise.resolve({ statusCode: 200, responseBody: 'ok', latencyMs: 1 })), dashboardDir: null },
  );
  return { app: sandpay.app, sandpay, sent };
}

const phonepeToken = async (app: SandPay['app']) => {
  const demo = DEMO_CREDENTIALS.phonepe;
  const res = await app.inject({ method: 'POST', url: '/apis/pg-sandbox/v1/oauth/token', ...form({ client_id: demo.id, client_secret: demo.secret, client_version: '1', grant_type: 'client_credentials' }) });
  return `O-Bearer ${res.json<{ access_token: string }>().access_token}`;
};
const CF = { 'x-client-id': DEMO_CREDENTIALS.cashfree.id, 'x-client-secret': DEMO_CREDENTIALS.cashfree.secret, 'x-api-version': '2023-08-01' };
const cfOrder = (id: string, notify?: string) => ({ order_id: id, order_amount: 10, order_currency: 'INR', customer_details: { customer_id: 'c_1', customer_phone: '9999999999' }, ...(notify && { order_meta: { notify_url: notify } }) });

describe('multi-gateway server', () => {
  it('reports every gateway and its base path in health', async () => {
    const { app } = await start();
    const health = (await app.inject('/_sandpay/health')).json<{ gateways: { id: string; basePath: string }[] }>();
    expect(health.gateways.map((g) => g.id)).toEqual(AVAILABLE_GATEWAYS());
    expect(health.gateways.find((g) => g.id === 'cashfree')?.basePath).toBe('/pg');
  });

  it('serves only the enabled gateways', async () => {
    const { app } = await start({ gateways: ['cashfree'] });
    expect((await app.inject({ method: 'POST', url: '/apis/pg-sandbox/checkout/v2/pay', payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/pg/orders/x', headers: CF })).json()).toMatchObject({ code: 'order_not_found' });
  });

  it("signs each gateway's webhooks with that gateway's scheme", async () => {
    const { app, sandpay, sent } = await start();
    const auth = await phonepeToken(app);
    const { redirectUrl } = (await app.inject({ method: 'POST', url: '/apis/pg-sandbox/checkout/v2/pay', headers: { authorization: auth }, payload: { merchantOrderId: 'MO-1', amount: 1000, paymentFlow: { type: 'PG_CHECKOUT' } } })).json<{ redirectUrl: string }>();
    await app.inject({ method: 'POST', url: new URL(redirectUrl).pathname, ...form({ method: 'upi', outcome: 'success' }) });
    await sandpay.tick();
    const phonepe = sent.find((r) => r.url.endsWith('/phonepe'));
    expect(phonepe && verifyPhonePe(phonepe.headers.authorization, 'merchant', 'callback-pass')).toBe(true);
    expect(JSON.parse(phonepe?.body ?? '{}')).toMatchObject({ event: 'checkout.order.completed' });
    expect(sent.some((r) => r.url.endsWith('/razorpay'))).toBe(false);
  });

  it("delivers Cashfree webhooks to the order's notify_url, signed with the secret key", async () => {
    const { app, sandpay, sent } = await start();
    const { payment_session_id } = (await app.inject({ method: 'POST', url: '/pg/orders', headers: CF, payload: cfOrder('cf_1', 'http://localhost:4000/notify') })).json<{ payment_session_id: string }>();
    await app.inject({ method: 'POST', url: `/_sandpay/pay/cashfree/${payment_session_id}`, ...form({ method: 'card', outcome: 'success' }) });
    await sandpay.tick();
    const hook = sent.find((r) => r.url === 'http://localhost:4000/notify');
    expect(hook).toBeDefined();
    expect(verifyCashfree(hook?.headers['x-webhook-signature'], hook?.body ?? '', hook?.headers['x-webhook-timestamp'], DEMO_CREDENTIALS.cashfree.secret)).toBe(true);
  });

  it('sends PayU and Paytm webhooks as signed forms', async () => {
    const { app, sandpay, sent } = await start();
    const payu = DEMO_CREDENTIALS.payu;
    const fields = { key: payu.id, txnid: 'TXN-S', amount: '5.00', productinfo: 'p', firstname: 'f', email: 'e@x.in', phone: '9999999999', surl: 'http://localhost:3000/s', furl: 'http://localhost:3000/f' };
    const { requestHash } = await import('@sandpay/provider-payu');
    const page = (await app.inject({ method: 'POST', url: '/_payment', ...form({ ...fields, hash: requestHash(fields, payu.secret) }) })).headers.location ?? '';
    await app.inject({ method: 'POST', url: page, ...form({ method: 'upi', outcome: 'success' }) });
    await sandpay.tick();
    const payuHook = new URLSearchParams(sent.find((r) => r.url.endsWith('/payu'))?.body);
    expect(payuHook.get('hash')).toBe(responseHash({ ...fields, status: 'success' }, payu.secret));

    const { generateSignature } = await import('@sandpay/provider-paytm');
    const mid = DEMO_CREDENTIALS.paytm.id;
    const body = { requestType: 'Payment', mid, orderId: 'PT-1', txnAmount: { value: '1.00' }, userInfo: { custId: 'c' } };
    const init = await app.inject({ method: 'POST', url: `/theia/api/v1/initiateTransaction?mid=${mid}&orderId=PT-1`, payload: { body, head: { signature: generateSignature(JSON.stringify(body), DEMO_CREDENTIALS.paytm.secret) } } });
    const token = init.json<{ body: { txnToken: string } }>().body.txnToken;
    await app.inject({ method: 'POST', url: `/_sandpay/pay/paytm/${token}`, ...form({ method: 'upi', outcome: 'success' }) });
    await sandpay.tick();
    const paytmHook = Object.fromEntries(new URLSearchParams(sent.find((r) => r.url.endsWith('/paytm'))?.body));
    expect(verifyPaytm(paytmHook, DEMO_CREDENTIALS.paytm.secret, paytmHook.CHECKSUMHASH)).toBe(true);
  });
});

describe('chaos presets on the server', () => {
  const paidCashfreeOrder = async (chaos: string, notify = 'http://localhost:4000/notify') => {
    // refund_fails needs refunds to stay pending for a moment (the default is 5 s).
    const ctx = await start({ refundDelaySeconds: 5 });
    const { payment_session_id } = (await ctx.app.inject({ method: 'POST', url: '/pg/orders', headers: CF, payload: cfOrder('chaos_1', notify) })).json<{ payment_session_id: string }>();
    const order = ctx.sandpay.engine.findOrderByReference('cashfree', 'chaos_1');
    ctx.sandpay.engine.updateOrderMeta(order?.id ?? '', { chaos });
    await ctx.app.inject({ method: 'POST', url: `/_sandpay/pay/cashfree/${payment_session_id}`, ...form({ method: 'upi', outcome: 'success' }) });
    await ctx.sandpay.tick();
    return { ...ctx, orderId: order?.id ?? '' };
  };

  it('drops every webhook for missing_webhook', async () => {
    const { sent } = await paidCashfreeOrder('missing_webhook');
    expect(sent).toEqual([]);
  });

  it('sends every webhook twice for duplicate_webhook', async () => {
    const { sent } = await paidCashfreeOrder('duplicate_webhook');
    expect(sent).toHaveLength(2);
    expect(sent[0]?.body).toBe(sent[1]?.body);
  });

  it('holds webhooks back for late_webhook', async () => {
    const { sent, sandpay } = await paidCashfreeOrder('late_webhook');
    expect(sent).toEqual([]);
    expect(sandpay.dispatcher.list()[0]?.notes).toContain('delayed');
  });

  it('resolves late_success payments on a later tick', async () => {
    const { sandpay, orderId } = await paidCashfreeOrder('late_success');
    expect(sandpay.engine.listPayments({ orderId })[0]?.status).toBe('created');
    sandpay.engine.advanceTime(31_000);
    await sandpay.tick();
    expect(sandpay.engine.listPayments({ orderId })[0]?.status).toBe('captured');
  });

  it('fails refunds for refund_fails', async () => {
    const { app, sandpay } = await paidCashfreeOrder('refund_fails');
    await app.inject({ method: 'POST', url: '/pg/orders/chaos_1/refunds', headers: CF, payload: { refund_id: 'rf_x', refund_amount: 5 } });
    sandpay.engine.advanceTime(6_000);
    await sandpay.tick();
    expect((await app.inject({ method: 'GET', url: '/pg/orders/chaos_1/refunds/rf_x', headers: CF })).json()).toMatchObject({ refund_status: 'CANCELLED' });
  });
});

describe('payment simulator', () => {
  it('uses live odds for the Auto outcome', async () => {
    const { app, sandpay } = await start({ odds: { success: 0, pending: 1, failure: 0 } });
    const { payment_session_id } = (await app.inject({ method: 'POST', url: '/pg/orders', headers: CF, payload: cfOrder('sim_1') })).json<{ payment_session_id: string }>();
    expect((await app.inject(`/_sandpay/pay/cashfree/${payment_session_id}`)).body).toContain('value="auto"');
    await app.inject({ method: 'POST', url: `/_sandpay/pay/cashfree/${payment_session_id}`, ...form({ method: 'upi', outcome: 'auto' }) });
    expect(sandpay.engine.listPayments()[0]?.status).toBe('created');
    sandpay.setOdds(null);
    expect(sandpay.odds()).toBeNull();
  });
});
