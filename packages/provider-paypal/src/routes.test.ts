import { describe, expect, it } from 'vitest';
import { buildTestApp, DEMO, type PaypalOrder } from './test-helpers.ts';

describe('PayPal OAuth', () => {
  it('needs client credentials and a bearer token', async () => {
    const { app } = await buildTestApp();
    expect((await app.inject({ method: 'POST', url: '/v1/oauth2/token', headers: { authorization: `Basic ${Buffer.from(`${DEMO.id}:nope`).toString('base64')}` }, payload: { grant_type: 'client_credentials' } })).json()).toMatchObject({ error: 'invalid_client' });
    expect((await app.inject({ method: 'GET', url: '/v2/checkout/orders/X' })).statusCode).toBe(401);
  });
});

describe('PayPal Orders v2', () => {
  it('creates, approves and captures an order', async () => {
    const { api, createOrder, approve } = await buildTestApp();
    const order = await createOrder('PP-1');
    expect(order).toMatchObject({ status: 'PAYER_ACTION_REQUIRED', links: expect.arrayContaining([expect.objectContaining({ rel: 'payer-action', href: `http://localhost:4010/_sandpay/pay/paypal/${order.id}` })]) as unknown });
    const back = new URL((await approve(order, 'success')).headers.location ?? '');
    expect(back.pathname).toBe('/paypal/return');
    expect(back.searchParams.get('token')).toBe(order.id);
    expect(back.searchParams.get('PayerID')).toMatch(/^[0-9A-Y]{13}$/);
    expect((await api('GET', `/v2/checkout/orders/${order.id}`)).json()).toMatchObject({ status: 'APPROVED' });
    const captured = (await api('POST', `/v2/checkout/orders/${order.id}/capture`, {})).json<PaypalOrder>();
    expect(captured).toMatchObject({ status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ status: 'COMPLETED', amount: { currency_code: 'USD', value: '25.00' }, custom_id: 'cust-1' }] } }] });
    expect((await api('POST', `/v2/checkout/orders/${order.id}/capture`, {})).json()).toMatchObject({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
  });

  it('answers INSTRUMENT_DECLINED, lets the buyer approve again, and returns to cancel_url on cancel', async () => {
    const { api, createOrder, approve } = await buildTestApp();
    const failed = await createOrder('PP-2');
    expect((await api('POST', `/v2/checkout/orders/${failed.id}/capture`, {})).json()).toMatchObject({ details: [{ issue: 'ORDER_NOT_APPROVED' }] });
    await approve(failed, 'insufficient_funds');
    const declined = await api('POST', `/v2/checkout/orders/${failed.id}/capture`, {});
    expect(declined.statusCode).toBe(422);
    expect(declined.json()).toMatchObject({ details: [{ issue: 'INSTRUMENT_DECLINED' }], links: [{ rel: 'redirect' }] });
    expect((await api('GET', `/v2/checkout/orders/${failed.id}`)).json()).toMatchObject({ status: 'PAYER_ACTION_REQUIRED' });
    await approve(failed, 'success');
    expect((await api('POST', `/v2/checkout/orders/${failed.id}/capture`, {})).json()).toMatchObject({ status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ status: 'COMPLETED' }] } }] });
    const cancelled = await createOrder('PP-3');
    expect(new URL((await approve(cancelled, 'cancelled')).headers.location ?? '').pathname).toBe('/paypal/cancel');
  });

  it('validates the body and honours PayPal-Request-Id', async () => {
    const { api } = await buildTestApp();
    expect((await api('POST', '/v2/checkout/orders', { intent: 'CAPTURE', purchase_units: [{ amount: { currency_code: 'USD', value: 'abc' } }] })).json()).toMatchObject({ name: 'INVALID_REQUEST', details: [{ issue: 'INVALID_PARAMETER_VALUE' }] });
    const body = { intent: 'CAPTURE', purchase_units: [{ amount: { currency_code: 'USD', value: '5.00' } }] };
    const first = (await api('POST', '/v2/checkout/orders', body, { 'paypal-request-id': 'r-1' })).json<PaypalOrder>();
    expect((await api('POST', '/v2/checkout/orders', body, { 'paypal-request-id': 'r-1' })).json<PaypalOrder>().id).toBe(first.id);
    expect(first.links.map((l) => l.rel)).toContain('approve');
  });
});

describe('PayPal refunds', () => {
  it('refunds part of a capture and reports the refund', async () => {
    const { api, createOrder, approve, engine } = await buildTestApp();
    const order = await createOrder('PP-R');
    await approve(order, 'success');
    const capture = (await api('POST', `/v2/checkout/orders/${order.id}/capture`, {})).json<PaypalOrder>().purchase_units[0]?.payments?.captures[0];
    const refund = (await api('POST', `/v2/payments/captures/${capture?.id ?? ''}/refund`, { amount: { currency_code: 'USD', value: '10.00' }, invoice_id: 'INV-R1' })).json<{ id: string; status: string }>();
    expect(refund.status).toBe('PENDING');
    engine.advanceTime(5_000);
    expect((await api('GET', `/v2/payments/refunds/${refund.id}`)).json()).toMatchObject({ status: 'COMPLETED', amount: { value: '10.00' }, invoice_id: 'INV-R1' });
    expect((await api('GET', `/v2/payments/captures/${capture?.id ?? ''}`)).json()).toMatchObject({ status: 'PARTIALLY_REFUNDED' });
    expect((await api('POST', `/v2/payments/captures/${capture?.id ?? ''}/refund`, { amount: { currency_code: 'USD', value: '99.00' } })).json()).toMatchObject({ details: [{ issue: 'REFUND_AMOUNT_EXCEEDED' }] });
  });

  it('is also served under /paypal', async () => {
    const { api } = await buildTestApp();
    expect((await api('GET', '/paypal/v2/checkout/orders/NOPE')).statusCode).toBe(404);
  });
});
