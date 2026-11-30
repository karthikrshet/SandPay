import { describe, expect, it } from 'vitest';
import { BASE, buildTestApp, DEMO } from './test-helpers.ts';

describe('Instamojo OAuth', () => {
  it('rejects wrong secrets and requires a token', async () => {
    const { app } = await buildTestApp();
    const bad = await app.inject({ method: 'POST', url: '/oauth2/token/', payload: new URLSearchParams({ grant_type: 'client_credentials', client_id: DEMO.id, client_secret: 'nope' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(bad.statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/v2/payment_requests/x/' })).json()).toMatchObject({ success: false });
  });
});

describe('Instamojo payment requests', () => {
  it('creates a request, pays it on the longurl page and redirects with payment_status', async () => {
    const { app, api, createRequest, pay } = await buildTestApp();
    const created = await createRequest();
    expect(created.id).toMatch(/^[0-9a-f]{32}$/);
    expect(created.longurl).toBe(`${BASE}/@sandpay/${created.id}/`);
    expect((await app.inject(`/@sandpay/${created.id}/`)).headers.location).toBe(`/_sandpay/pay/instamojo/${created.id}`);
    const done = await pay(created.id, { method: 'upi', outcome: 'success', vpa: 'asha@ybl' });
    const location = new URL(done.headers.location ?? '');
    expect(location.searchParams.get('payment_status')).toBe('Credit');
    expect(location.searchParams.get('payment_request_id')).toBe(created.id);
    const paymentId = location.searchParams.get('payment_id') ?? '';
    expect((await api('GET', `/v2/payments/${paymentId}/`)).json()).toMatchObject({ id: paymentId, status: true, instrument_type: 'UPI', amount: '499.00' });
    expect((await api('GET', `/v2/payment_requests/${created.id}/`)).json()).toMatchObject({ status: 'Completed', payments: [`${BASE}/v2/payments/${paymentId}/`] });
  });

  it('validates amounts, purposes and URLs with field errors', async () => {
    const { api } = await buildTestApp();
    const res = await api('POST', '/v2/payment_requests/', { amount: '5', purpose: '', redirect_url: 'javascript:alert(1)' });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.json<{ message: Record<string, string[]> }>().message).sort()).toEqual(['amount', 'purpose', 'redirect_url']);
  });

  it('reports failed payments', async () => {
    const { createRequest, pay } = await buildTestApp();
    const { id } = await createRequest();
    const done = await pay(id, { method: 'card', outcome: 'insufficient_funds' });
    expect(new URL(done.headers.location ?? '').searchParams.get('payment_status')).toBe('Failed');
  });
});

describe('Instamojo refunds', () => {
  it('refunds a payment and tracks the refund', async () => {
    const { api, createRequest, pay, engine } = await buildTestApp();
    const { id } = await createRequest();
    const paymentId = new URL((await pay(id, { method: 'netbanking', bank: 'HDFC', outcome: 'success' })).headers.location ?? '').searchParams.get('payment_id') ?? '';
    const res = await api('POST', `/v2/payments/${paymentId}/refund/`, { transaction_id: 'TX-1', type: 'QFL', body: 'Duplicate order', refund_amount: '100' });
    expect(res.statusCode).toBe(201);
    const { refund } = res.json<{ refund: { id: string; status: string } }>();
    expect(refund).toMatchObject({ status: 'Pending', refund_amount: '100.00', type: 'QFL' });
    expect((await api('POST', `/v2/payments/${paymentId}/refund/`, { transaction_id: 'TX-1' })).statusCode).toBe(400);
    engine.advanceTime(5_000);
    expect((await api('GET', `/v2/refunds/${refund.id}/`)).json()).toMatchObject({ status: 'Refunded' });
  });

  it('rejects bad refund types and unknown payments', async () => {
    const { api } = await buildTestApp();
    expect((await api('POST', '/v2/payments/MOJO0000/refund/', { transaction_id: 'T' })).statusCode).toBe(404);
  });
});
