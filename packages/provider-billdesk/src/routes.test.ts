import { describe, expect, it } from 'vitest';
import { decodeJws, signJws, verifyJws } from './jws.ts';
import { buildTestApp, CLIENT, DEMO, hiddenFields } from './test-helpers.ts';

interface OrderBody { bdorderid: string; links: { href: string; parameters: { mercid: string; bdorderid: string; rdata: string } }[] }

const create = async (t: Awaited<ReturnType<typeof buildTestApp>>, orderid: string) => (await t.call<OrderBody>('/orders/create', { orderid, amount: '300.00', currency: '356', ru: 'http://localhost:3000/billdesk/return', order_date: '2026-11-30T12:00:00+05:30', itemcode: 'DIRECT' })).body;

describe('BillDesk orders', () => {
  it('creates an order, opens the SDK page and returns a signed transaction_response', async () => {
    const t = await buildTestApp();
    const order = await create(t, 'BD-1');
    const link = order.links[0];
    expect(link?.href).toBe('http://localhost:4010/u2/web/v1_2/embeddedsdk');
    const opened = await t.form('/u2/web/v1_2/embeddedsdk', link?.parameters ?? { mercid: '', bdorderid: '', rdata: '' });
    expect(opened.headers.location).toBe(`/_sandpay/pay/billdesk/${order.bdorderid}`);
    const done = await t.form(opened.headers.location ?? '', { method: 'netbanking', bank: 'HDFC', outcome: 'success' });
    const fields = hiddenFields(done.body);
    expect(fields.orderid).toBe('BD-1');
    expect(verifyJws(fields.transaction_response ?? '', DEMO.secret)).toBe(true);
    expect(decodeJws(fields.transaction_response ?? '')?.payload).toMatchObject({ auth_status: '0300', orderid: 'BD-1' });
    expect((await t.call('/transactions/get', { orderid: 'BD-1' })).body).toMatchObject({ auth_status: '0300', amount: '300.00' });
  });

  it('requires headers, a valid JWS and a unique orderid', async () => {
    const t = await buildTestApp();
    const bad = await t.app.inject({ method: 'POST', url: '/payments/ve1_2/orders/create', payload: signJws({ mercid: DEMO.id }, CLIENT, 'wrong'), headers: { 'content-type': 'application/jose', 'bd-traceid': 't', 'bd-timestamp': '1' } });
    expect(bad.statusCode).toBe(401);
    expect((await t.app.inject({ method: 'POST', url: '/payments/ve1_2/orders/create', payload: 'x', headers: { 'content-type': 'application/jose' } })).statusCode).toBe(400);
    await create(t, 'BD-2');
    expect((await t.call('/orders/create', { orderid: 'BD-2', amount: '1.00', ru: 'http://x.in' })).status).toBe(409);
    expect((await t.form('/u2/web/v1_2/embeddedsdk', { mercid: DEMO.id, bdorderid: 'nope', rdata: 'x' })).statusCode).toBe(400);
  });
});

describe('BillDesk refunds', () => {
  it('refunds a transaction and reports the refund status', async () => {
    const t = await buildTestApp();
    const order = await create(t, 'BD-R');
    await t.form(`/_sandpay/pay/billdesk/${order.bdorderid}`, { method: 'upi', outcome: 'success' });
    const txn = (await t.call<{ transactionid: string }>('/transactions/get', { orderid: 'BD-R' })).body;
    const refund = (await t.call<{ refundid: string; refund_status: string }>('/refunds/create', { transactionid: txn.transactionid, refund_amount: '100.00', merc_refund_ref_no: 'BR-1', currency: '356' })).body;
    expect(refund.refund_status).toBe('0700');
    t.engine.advanceTime(5_000);
    expect((await t.call('/refunds/get', { refundid: refund.refundid })).body).toMatchObject({ refund_status: '0799', refund_amount: '100.00' });
    expect((await t.call('/refunds/get', { merc_refund_ref_no: 'BR-1' })).body).toMatchObject({ refundid: refund.refundid });
  });
});
