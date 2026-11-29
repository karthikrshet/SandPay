import { describe, expect, it } from 'vitest';
import { buildTestApp, DEMO, payBody, SANDBOX } from './test-helpers.ts';

const form = (fields: Record<string, string>) => ({ payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

describe('PhonePe OAuth token', () => {
  it('issues an O-Bearer token on the sandbox and identity-manager paths', async () => {
    const { app } = await buildTestApp();
    for (const prefix of [SANDBOX, '/apis/identity-manager']) {
      const res = await app.inject({ method: 'POST', url: `${prefix}/v1/oauth/token`, ...form({ client_id: DEMO.id, client_secret: DEMO.secret, client_version: '1', grant_type: 'client_credentials' }) });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ token_type: 'O-Bearer', expires_in: 3600 });
    }
  });

  it('rejects wrong secrets and bad grant types', async () => {
    const { app } = await buildTestApp();
    const wrong = await app.inject({ method: 'POST', url: `${SANDBOX}/v1/oauth/token`, ...form({ client_id: DEMO.id, client_secret: 'nope', client_version: '1', grant_type: 'client_credentials' }) });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ success: false, code: 'AUTHORIZATION_FAILED' });
    const grant = await app.inject({ method: 'POST', url: `${SANDBOX}/v1/oauth/token`, ...form({ client_id: DEMO.id, client_secret: DEMO.secret, client_version: '1', grant_type: 'password' }) });
    expect(grant.statusCode).toBe(400);
  });

  it('requires a valid token on API calls', async () => {
    const { api } = await buildTestApp();
    expect((await api('POST', '/checkout/v2/pay', payBody('MO-1'), 'forged')).statusCode).toBe(401);
  });
});

describe('PhonePe Standard Checkout', () => {
  it('creates an order and returns a redirect URL to the hosted page', async () => {
    const { api, engine } = await buildTestApp();
    const res = await api('POST', '/checkout/v2/pay', payBody('MO-1'));
    expect(res.statusCode).toBe(200);
    const body = res.json<{ orderId: string; state: string; redirectUrl: string; expireAt: number }>();
    expect(body.state).toBe('PENDING');
    expect(body.orderId).toMatch(/^OMO/);
    expect(body.redirectUrl).toBe(`http://localhost:4010/_sandpay/pay/phonepe/${body.orderId}`);
    expect(engine.findOrderByReference('phonepe', 'MO-1')).toMatchObject({ amount: 10_000, gateway: 'phonepe' });
  });

  it('refuses duplicate merchantOrderIds and invalid bodies', async () => {
    const { api } = await buildTestApp();
    await api('POST', '/checkout/v2/pay', payBody('MO-1'));
    expect((await api('POST', '/checkout/v2/pay', payBody('MO-1'))).json()).toMatchObject({ code: 'BAD_REQUEST', message: 'merchantOrderId already exists' });
    expect((await api('POST', '/checkout/v2/pay', payBody('MO-2', 50))).statusCode).toBe(400);
    const unsafe = payBody('MO-3', 1000, { paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: 'javascript:alert(1)' } } });
    expect((await api('POST', '/checkout/v2/pay', unsafe)).statusCode).toBe(400);
  });

  it('runs the whole flow: pay page, redirect, status, refund', async () => {
    const { app, api, engine } = await buildTestApp();
    const { redirectUrl } = (await api('POST', '/checkout/v2/pay', payBody('MO-9'))).json<{ redirectUrl: string }>();
    const pagePath = new URL(redirectUrl).pathname;
    const page = await app.inject(pagePath);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('PhonePe sandbox');

    const paid = await app.inject({ method: 'POST', url: pagePath, ...form({ method: 'upi', outcome: 'success', vpa: 'karthik@ybl' }) });
    expect(paid.statusCode).toBe(303);
    expect(paid.headers.location).toBe('http://localhost:3000/phonepe/return');

    const status = (await api('GET', '/checkout/v2/order/MO-9/status')).json<{ state: string; paymentDetails: { state: string }[] }>();
    expect(status.state).toBe('COMPLETED');
    expect(status.paymentDetails[0]?.state).toBe('COMPLETED');

    const refund = await api('POST', '/payments/v2/refund', { merchantRefundId: 'MR-9', originalMerchantOrderId: 'MO-9', amount: 2500 });
    expect(refund.json()).toMatchObject({ amount: 2500, state: 'PENDING' });
    expect((await api('GET', '/payments/v2/refund/MR-9/status')).json()).toMatchObject({ state: 'PENDING', originalMerchantOrderId: 'MO-9' });
    engine.advanceTime(10_000);
    expect((await api('GET', '/payments/v2/refund/MR-9/status')).json()).toMatchObject({ state: 'COMPLETED', amount: 2500 });
  });

  it('serves the same API on the production prefix', async () => {
    const { app, token } = await buildTestApp();
    const res = await app.inject({ method: 'POST', url: '/apis/pg/checkout/v2/pay', payload: payBody('MO-P'), headers: { authorization: `O-Bearer ${await token()}` } });
    expect(res.statusCode).toBe(200);
  });

  it('creates SDK orders with a token', async () => {
    const { api } = await buildTestApp();
    const body = (await api('POST', '/checkout/v2/sdk/order', payBody('MO-SDK'))).json<{ token: string; orderId: string }>();
    expect(body.token).toBe(body.orderId);
  });

  it('answers 404s for unknown orders and refunds', async () => {
    const { api } = await buildTestApp();
    expect((await api('GET', '/checkout/v2/order/NOPE/status')).json()).toMatchObject({ code: 'ORDER_NOT_FOUND' });
    expect((await api('GET', '/payments/v2/refund/NOPE/status')).statusCode).toBe(404);
  });

  it('refuses refunds on unpaid orders and duplicate refund ids', async () => {
    const { app, api } = await buildTestApp();
    await api('POST', '/checkout/v2/pay', payBody('MO-R'));
    expect((await api('POST', '/payments/v2/refund', { merchantRefundId: 'R1', originalMerchantOrderId: 'MO-R', amount: 100 })).statusCode).toBe(400);
    const { redirectUrl } = (await api('POST', '/checkout/v2/pay', payBody('MO-R2'))).json<{ redirectUrl: string }>();
    await app.inject({ method: 'POST', url: new URL(redirectUrl).pathname, ...form({ method: 'card', outcome: 'success' }) });
    await api('POST', '/payments/v2/refund', { merchantRefundId: 'R2', originalMerchantOrderId: 'MO-R2', amount: 100 });
    expect((await api('POST', '/payments/v2/refund', { merchantRefundId: 'R2', originalMerchantOrderId: 'MO-R2', amount: 100 })).json()).toMatchObject({ message: 'merchantRefundId already exists' });
  });
});

describe('PhonePe chaos and faults', () => {
  it('times out status checks for status_timeout orders', async () => {
    const { api, engine } = await buildTestApp();
    await api('POST', '/checkout/v2/pay', payBody('MO-T'));
    const order = engine.findOrderByReference('phonepe', 'MO-T');
    engine.updateOrderMeta(order?.id ?? '', { chaos: 'status_reset' });
    await expect(api('GET', '/checkout/v2/order/MO-T/status')).rejects.toThrow();
  });

  it('answers 429 in the PhonePe envelope when rate limiting is injected', async () => {
    const { api, faults } = await buildTestApp();
    await api('GET', '/checkout/v2/order/x/status');
    faults.rateLimitRate = 1;
    expect((await api('POST', '/checkout/v2/pay', payBody('MO-F'))).json()).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  });
});
