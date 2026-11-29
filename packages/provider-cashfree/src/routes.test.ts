import { describe, expect, it } from 'vitest';
import { buildTestApp, HEADERS, orderBody } from './test-helpers.ts';

const form = (fields: Record<string, string>) => ({ payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

describe('Cashfree auth headers', () => {
  it('rejects bad secrets and missing api versions', async () => {
    const { app } = await buildTestApp();
    const bad = await app.inject({ method: 'GET', url: '/pg/orders/x', headers: { ...HEADERS, 'x-client-secret': 'nope' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json()).toMatchObject({ type: 'authentication_error' });
    const noVersion = await app.inject({ method: 'GET', url: '/pg/orders/x', headers: { 'x-client-id': HEADERS['x-client-id'], 'x-client-secret': HEADERS['x-client-secret'] } });
    expect(noVersion.json()).toMatchObject({ message: 'x-api-version missing in request header' });
  });
});

describe('Cashfree orders', () => {
  it('creates an order with a payment session', async () => {
    const { api } = await buildTestApp();
    const res = await api('POST', '/orders', orderBody('cf_order_1'));
    expect(res.statusCode).toBe(200);
    const body = res.json<{ order_status: string; payment_session_id: string; order_amount: number; order_id: string }>();
    expect(body).toMatchObject({ order_id: 'cf_order_1', order_amount: 499, order_status: 'ACTIVE', entity: 'order' });
    expect(body.payment_session_id).toMatch(/^session_/);
    expect((await api('GET', '/orders/cf_order_1')).json()).toMatchObject({ order_id: 'cf_order_1', order_status: 'ACTIVE' });
  });

  it('generates an order_id when none is sent and refuses duplicates', async () => {
    const { api } = await buildTestApp();
    const { order_id } = (await api('POST', '/orders', { ...orderBody('x'), order_id: undefined })).json<{ order_id: string }>();
    expect(order_id).toMatch(/^order_[0-9a-f]{18}$/);
    await api('POST', '/orders', orderBody('dup'));
    expect((await api('POST', '/orders', orderBody('dup'))).statusCode).toBe(409);
  });

  it('validates bodies with Cashfree-style messages', async () => {
    const { api } = await buildTestApp();
    const res = await api('POST', '/orders', { ...orderBody('bad'), order_amount: 0.5 });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ type: 'invalid_request_error', message: expect.stringContaining('order_amount') as unknown });
    expect((await api('POST', '/orders', orderBody('bad2', { order_meta: { return_url: 'javascript:alert(1)' } }))).statusCode).toBe(400);
  });

  it('terminates unpaid orders', async () => {
    const { api } = await buildTestApp();
    await api('POST', '/orders', orderBody('term'));
    expect((await api('PATCH', '/orders/term', { order_status: 'TERMINATED' })).json()).toMatchObject({ order_status: 'TERMINATED' });
    expect((await api('PATCH', '/orders/term', { order_status: 'PAID' })).statusCode).toBe(400);
  });

  it('answers 404 for unknown orders', async () => {
    const { api } = await buildTestApp();
    expect((await api('GET', '/orders/nope')).json()).toMatchObject({ code: 'order_not_found' });
  });
});

describe('Cashfree checkout flow', () => {
  it('pays on the hosted page, redirects to return_url and lists the payment', async () => {
    const { app, api } = await buildTestApp();
    const { payment_session_id } = (await api('POST', '/orders', orderBody('flow_1'))).json<{ payment_session_id: string }>();
    const page = `/_sandpay/pay/cashfree/${payment_session_id}`;
    expect((await app.inject(page)).body).toContain('Cashfree sandbox');
    const paid = await app.inject({ method: 'POST', url: page, ...form({ method: 'paylater', paylater_provider: 'lazypay', outcome: 'success' }) });
    expect(paid.headers.location).toBe('http://localhost:3000/cashfree/return?order_id=flow_1');
    const payments = (await api('GET', '/orders/flow_1/payments')).json<{ payment_status: string; payment_group: string; cf_payment_id: string }[]>();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ payment_status: 'SUCCESS', payment_group: 'pay_later' });
    expect((await api('GET', `/orders/flow_1/payments/${payments[0]?.cf_payment_id}`)).json()).toMatchObject({ payment_status: 'SUCCESS' });
    expect((await api('GET', '/orders/flow_1')).json()).toMatchObject({ order_status: 'PAID' });
  });

  it('runs a UPI collect request that resolves a few seconds later', async () => {
    const { api, engine } = await buildTestApp();
    const { payment_session_id } = (await api('POST', '/orders', orderBody('collect_1'))).json<{ payment_session_id: string }>();
    const res = await api('POST', '/orders/sessions', { payment_session_id, payment_method: { upi: { channel: 'collect', upi_id: 'karthik@ybl' } } });
    expect(res.json()).toMatchObject({ action: 'custom', channel: 'collect', payment_method: 'upi' });
    expect((await api('GET', '/orders/collect_1/payments')).json()).toMatchObject([{ payment_status: 'PENDING' }]);
    engine.advanceTime(5_000);
    const { resolveDuePayments } = await import('@sandpay/gateway-kit');
    resolveDuePayments(engine);
    expect((await api('GET', '/orders/collect_1/payments')).json()).toMatchObject([{ payment_status: 'SUCCESS', payment_method: { upi: { channel: 'collect', upi_id: 'karthik@ybl' } } }]);
  });

  it('returns UPI intent links and QR codes', async () => {
    const { api } = await buildTestApp();
    const { payment_session_id } = (await api('POST', '/orders', orderBody('intent_1'))).json<{ payment_session_id: string }>();
    const intent = (await api('POST', '/orders/sessions', { payment_session_id, payment_method: { upi: { channel: 'link' } } })).json<{ data: { payload: Record<string, string> } }>();
    expect(intent.data.payload.default).toMatch(/^upi:\/\/pay\?/);
    expect(intent.data.payload.phonepe).toMatch(/^phonepe:\/\/pay\?/);
    const { payment_session_id: s2 } = (await api('POST', '/orders', orderBody('qr_1'))).json<{ payment_session_id: string }>();
    const qr = (await api('POST', '/orders/sessions', { payment_session_id: s2, payment_method: { upi: { channel: 'qrcode' } } })).json<{ data: { payload: { qrcode: string } } }>();
    expect(qr.data.payload.qrcode).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it('uses simulator odds and magic ids for collect requests', async () => {
    const { api, engine } = await buildTestApp({ success: 0, pending: 0, failure: 1 });
    const { payment_session_id } = (await api('POST', '/orders', orderBody('odds_1'))).json<{ payment_session_id: string }>();
    await api('POST', '/orders/sessions', { payment_session_id, payment_method: { upi: { channel: 'collect', upi_id: 'karthik@ybl' } } });
    expect(engine.listPayments()[0]?.notes.sandpay_resolve_outcome).not.toBe('success');
    const { payment_session_id: s2 } = (await api('POST', '/orders', orderBody('magic_1'))).json<{ payment_session_id: string }>();
    await api('POST', '/orders/sessions', { payment_session_id: s2, payment_method: { upi: { channel: 'collect', upi_id: 'success@sandpay' } } });
    expect(engine.listPayments()[0]?.notes.sandpay_resolve_outcome).toBe('success');
  });

  it('sends cards and other methods to the hosted page', async () => {
    const { api } = await buildTestApp();
    const { payment_session_id } = (await api('POST', '/orders', orderBody('card_1'))).json<{ payment_session_id: string }>();
    const res = (await api('POST', '/orders/sessions', { payment_session_id, payment_method: { app: { provider: 'cred', phone: '9999999999' } } })).json<{ action: string; data: { url: string } }>();
    expect(res).toMatchObject({ action: 'link', data: { url: `http://localhost:4010/_sandpay/pay/cashfree/${payment_session_id}` } });
  });

  it('rejects invalid sessions and collect requests without a UPI id', async () => {
    const { api } = await buildTestApp();
    expect((await api('POST', '/orders/sessions', { payment_session_id: 'session_nope', payment_method: { upi: { channel: 'link' } } })).json()).toMatchObject({ code: 'payment_session_id_invalid' });
    const { payment_session_id } = (await api('POST', '/orders', orderBody('nocollect'))).json<{ payment_session_id: string }>();
    expect((await api('POST', '/orders/sessions', { payment_session_id, payment_method: { upi: { channel: 'collect' } } })).statusCode).toBe(400);
  });
});

describe('Cashfree refunds', () => {
  it('creates, lists and fetches refunds in rupees', async () => {
    const { app, api, engine } = await buildTestApp();
    const { payment_session_id } = (await api('POST', '/orders', orderBody('rf_order'))).json<{ payment_session_id: string }>();
    await app.inject({ method: 'POST', url: `/_sandpay/pay/cashfree/${payment_session_id}`, ...form({ method: 'card', outcome: 'success' }) });
    const created = await api('POST', '/orders/rf_order/refunds', { refund_id: 'rf_1', refund_amount: 100.5, refund_note: 'size issue' });
    expect(created.json()).toMatchObject({ refund_id: 'rf_1', refund_amount: 100.5, refund_status: 'PENDING', refund_note: 'size issue' });
    expect((await api('POST', '/orders/rf_order/refunds', { refund_id: 'rf_1', refund_amount: 1 })).statusCode).toBe(409);
    engine.advanceTime(5_000);
    expect((await api('GET', '/orders/rf_order/refunds/rf_1')).json()).toMatchObject({ refund_status: 'SUCCESS' });
    expect((await api('GET', '/orders/rf_order/refunds')).json()).toHaveLength(1);
    expect((await api('POST', '/orders/rf_order/refunds', { refund_id: 'rf_2', refund_amount: 9999 })).json()).toMatchObject({ code: 'refund_amount_invalid' });
  });

  it('refuses refunds on unpaid orders', async () => {
    const { api } = await buildTestApp();
    await api('POST', '/orders', orderBody('unpaid'));
    expect((await api('POST', '/orders/unpaid/refunds', { refund_id: 'r', refund_amount: 1 })).json()).toMatchObject({ code: 'refund_not_allowed' });
  });
});

describe('Cashfree chaos', () => {
  it('times out order fetches for status_timeout orders', async () => {
    const { api, engine } = await buildTestApp();
    await api('POST', '/orders', orderBody('slow'));
    engine.updateOrderMeta(engine.findOrderByReference('cashfree', 'slow')?.id ?? '', { chaos: 'status_reset' });
    await expect(api('GET', '/orders/slow')).rejects.toThrow();
  });
});
