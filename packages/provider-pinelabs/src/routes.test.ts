import { describe, expect, it } from 'vitest';
import { callbackSignature } from './signing.ts';
import { buildTestApp, DEMO } from './test-helpers.ts';

describe('Plural auth', () => {
  it('issues tokens and refuses calls without one', async () => {
    const { app } = await buildTestApp();
    expect((await app.inject({ method: 'POST', url: '/api/auth/v1/token', payload: { client_id: DEMO.id, client_secret: 'x', grant_type: 'client_credentials' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/pay/v1/orders/x' })).json()).toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

describe('Plural hosted checkout', () => {
  it('creates an order, pays it and calls back with a signed status', async () => {
    const { checkout, pay, api } = await buildTestApp();
    const created = await checkout('PL-1');
    expect(created).toMatchObject({ response_code: 200, redirect_url: `http://localhost:4010/_sandpay/pay/pinelabs/${created.order_id}` });
    const done = await pay(created.redirect_url, { method: 'card', card_type: 'credit', outcome: 'success' });
    const params = Object.fromEntries(new URL(done.headers.location ?? '').searchParams);
    expect(params).toMatchObject({ order_id: created.order_id, status: 'PROCESSED' });
    expect(params.signature).toBe(callbackSignature(created.order_id, 'PROCESSED', DEMO.secret));
    expect((await api('GET', `/pay/v1/orders/${created.order_id}`)).json()).toMatchObject({ data: { status: 'PROCESSED', merchant_order_reference: 'PL-1', merchant_id: 'SANDPAYUAT01', payments: [{ payment_method: 'CARD', status: 'PROCESSED' }] } });
  });

  it('validates input and refuses duplicates', async () => {
    const { checkout, api } = await buildTestApp();
    expect(await checkout('PL-2', { order_amount: { value: 10.5 } })).toMatchObject({ code: 'INVALID_REQUEST' });
    await checkout('PL-3');
    expect(await checkout('PL-3')).toMatchObject({ code: 'DUPLICATE_REQUEST' });
    expect((await api('GET', '/pay/v1/orders/nope')).statusCode).toBe(404);
  });

  it('cancels unpaid orders', async () => {
    const { checkout, api, app } = await buildTestApp();
    const { order_id } = await checkout('PL-4');
    expect((await api('PUT', `/pay/v1/orders/${order_id}/cancel`)).json()).toMatchObject({ data: { status: 'CANCELLED' } });
    expect((await app.inject(`/_sandpay/pay/pinelabs/${order_id}`)).statusCode).toBe(404);
  });
});

describe('Plural refunds', () => {
  it('refunds and reports refund status', async () => {
    const { checkout, pay, api, engine } = await buildTestApp();
    const created = await checkout('PL-R');
    await pay(created.redirect_url, { method: 'upi', outcome: 'success' });
    const refund = (await api('POST', `/pay/v1/refunds/${created.order_id}`, { merchant_order_reference: 'PLR-1', refund_amount: { value: 10_000, currency: 'INR' } })).json<{ data: { order_id: string; status: string } }>();
    expect(refund.data).toMatchObject({ status: 'PENDING', type: 'REFUND' });
    engine.advanceTime(5_000);
    expect((await api('GET', `/pay/v1/refunds/${refund.data.order_id}`)).json()).toMatchObject({ data: { status: 'PROCESSED' } });
    expect((await api('GET', `/pay/v1/orders/${created.order_id}`)).json()).toMatchObject({ data: { status: 'PARTIALLY_REFUNDED' } });
  });
});
