import { describe, expect, it } from 'vitest';
import { verifyReturnSignature } from './signature.ts';
import { buildTestApp, DEMO } from './test-helpers.ts';

describe('Juspay auth', () => {
  it('needs a valid API key and a matching x-merchantid', async () => {
    const { app } = await buildTestApp();
    expect((await app.inject({ method: 'GET', url: '/juspay/orders/x', headers: { authorization: `Basic ${Buffer.from('WRONG:').toString('base64')}` } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/juspay/orders/x', headers: { authorization: `Basic ${Buffer.from(`${DEMO.id}:`).toString('base64')}`, 'x-merchantid': 'other' } })).json()).toMatchObject({ error_code: 'access_denied' });
  });
});

describe('Juspay session and payment page', () => {
  it('creates a session, pays, and returns with a verifiable signature', async () => {
    const { session, pay, api } = await buildTestApp();
    const created = await session('JP-1');
    expect(created).toMatchObject({ status: 'NEW', order_id: 'JP-1', sdk_payload: { service: 'in.juspay.hyperpay', payload: { merchantId: 'sandpay_test' } } });
    const done = await pay(created.payment_links.web, { method: 'upi', outcome: 'success' });
    const params = Object.fromEntries(new URL(done.headers.location ?? '').searchParams);
    expect(params).toMatchObject({ order_id: 'JP-1', status: 'CHARGED', status_id: '21', signature_algorithm: 'HMAC-SHA256' });
    expect(verifyReturnSignature(params, DEMO.secret)).toBe(true);
    expect((await api('GET', '/orders/JP-1')).json()).toMatchObject({ status: 'CHARGED', payment_method_type: 'UPI', amount: 1, merchant_id: 'sandpay_test' });
  });

  it('creates plain orders and validates input', async () => {
    const { api, session } = await buildTestApp();
    expect((await api('POST', '/orders', { order_id: 'JP-2', amount: '10.50', customer_id: 'c' })).json()).toMatchObject({ status: 'CREATED', order_id: 'JP-2' });
    expect((await api('POST', '/orders', { order_id: 'JP-2', amount: '10.50' })).json()).toMatchObject({ error_message: 'Order already exists with the given order_id' });
    expect((await api('POST', '/session', { order_id: 'JP-3', amount: '1.00' })).json()).toMatchObject({ error_message: 'customer_id is required' });
    expect(await session('JP-4', { return_url: 'javascript:alert(1)' })).toMatchObject({ error_code: 'invalid_request_error' });
  });

  it('reports failed and pending payments', async () => {
    const { session, pay, api } = await buildTestApp();
    const { payment_links } = await session('JP-5');
    await pay(payment_links.web, { method: 'upi', outcome: 'pending' });
    expect((await api('GET', '/orders/JP-5')).json()).toMatchObject({ status: 'PENDING_VBV', status_id: 23 });
    const second = await session('JP-6');
    const failed = await pay(second.payment_links.web, { method: 'card', outcome: 'insufficient_funds' });
    expect(new URL(failed.headers.location ?? '').searchParams.get('status')).toBe('AUTHORIZATION_FAILED');
  });
});

describe('Juspay refunds', () => {
  it('refunds by unique_request_id and reports refund status', async () => {
    const { session, pay, api, engine } = await buildTestApp();
    const { payment_links } = await session('JP-R', { amount: '100.00' });
    await pay(payment_links.web, { method: 'wallet', wallet: 'amazonpay', outcome: 'success' });
    const res = await api('POST', '/orders/JP-R/refunds', { unique_request_id: 'U-1', amount: '40.00' });
    expect(res.json()).toMatchObject({ amount_refunded: 40, refunds: [{ unique_request_id: 'U-1', status: 'PENDING' }] });
    expect((await api('POST', '/orders/JP-R/refunds', { unique_request_id: 'U-1', amount: '1.00' })).json()).toMatchObject({ error_message: 'Duplicate unique_request_id' });
    engine.advanceTime(5_000);
    expect((await api('GET', '/orders/JP-R')).json()).toMatchObject({ refunds: [{ status: 'SUCCESS' }] });
  });
});
