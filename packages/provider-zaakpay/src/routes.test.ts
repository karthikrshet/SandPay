import { describe, expect, it } from 'vitest';
import { fieldsChecksum } from './checksum.ts';
import { buildTestApp, DEMO, hiddenFields } from './test-helpers.ts';

const payForm = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

describe('Zaakpay transact', () => {
  it('opens the pay page and posts a checksummed response to returnUrl', async () => {
    const { app, transact } = await buildTestApp();
    const opened = await transact('ZP-1');
    expect(opened.statusCode).toBe(303);
    expect(opened.headers.location).toBe('/_sandpay/pay/zaakpay/ZP-1');
    const done = await app.inject({ method: 'POST', url: '/_sandpay/pay/zaakpay/ZP-1', payload: payForm({ method: 'upi', outcome: 'success' }), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(done.body).toContain('action="http://localhost:3000/zaakpay/return"');
    const { checksum, ...rest } = hiddenFields(done.body);
    expect(rest).toMatchObject({ orderId: 'ZP-1', amount: '49900', responseCode: '100', paymentMode: 'UPI' });
    expect(checksum).toBe(fieldsChecksum(rest, DEMO.secret));
  });

  it('rejects bad checksums, amounts and duplicates', async () => {
    const { transact, post } = await buildTestApp();
    expect((await post('/api/paymentTransact/V8', { ...Object.fromEntries(Object.entries({ merchantIdentifier: DEMO.id, orderId: 'X', amount: '100', currency: 'INR', buyerEmail: 'a@b.in', returnUrl: 'http://x.in' })), checksum: 'bad' })).json()).toMatchObject({ responseDescription: 'Checksum mismatch' });
    expect((await transact('ZP-2', { amount: '10.5' })).statusCode).toBe(400);
    await transact('ZP-3');
    expect((await transact('ZP-3')).json()).toMatchObject({ responseCode: '108' });
  });
});

describe('Zaakpay checkTxn and updateTxn', () => {
  it('reports status, refunds partially and lists refund details', async () => {
    const { app, transact, signed, engine } = await buildTestApp();
    await transact('ZP-R');
    expect((await signed('/checkTxn?v=5', { mode: '0', orderDetail: { orderId: 'ZP-R' } })).json()).toMatchObject({ orders: [{ txnStatus: 'INITIATED', responseCode: '190' }] });
    await app.inject({ method: 'POST', url: '/_sandpay/pay/zaakpay/ZP-R', payload: payForm({ method: 'card', card_type: 'debit', outcome: 'success' }), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect((await signed('/updateTxn', { mode: '0', updateDesired: 22, merchantRefId: 'ZR-1', orderDetail: { orderId: 'ZP-R', amount: '10000' } })).json()).toMatchObject({ responseCode: '230', refundAmount: '10000' });
    engine.advanceTime(5_000);
    expect((await signed('/checkTxn?v=5', { orderDetail: { orderId: 'ZP-R' } })).json()).toMatchObject({ orders: [{ txnStatus: 'PARTIALLY_REFUNDED', refundDetails: [{ merchantRefId: 'ZR-1', status: 'SUCCESS' }] }] });
  });

  it('rejects unsigned calls and unknown orders', async () => {
    const { post, signed } = await buildTestApp();
    expect((await post('/checkTxn', { data: JSON.stringify({ merchantIdentifier: DEMO.id }), checksum: 'nope' })).json()).toMatchObject({ responseCode: '180' });
    expect((await signed('/updateTxn', { updateDesired: 14, merchantRefId: 'R', orderDetail: { orderId: 'missing' } })).json()).toMatchObject({ responseCode: '183' });
  });
});
