import { describe, expect, it } from 'vitest';
import { secureHash } from './checksum.ts';
import { buildTestApp, DEMO, hiddenFields, xmlField } from './test-helpers.ts';

const payForm = { 'content-type': 'application/x-www-form-urlencoded' };

describe('Airpay payments', () => {
  it('opens the pay page and returns fields with a valid ap_SecureHash', async () => {
    const { app, pay, verify } = await buildTestApp();
    const opened = await pay('AP-1');
    expect(opened.headers.location).toBe('/_sandpay/pay/airpay/AP-1');
    const done = await app.inject({ method: 'POST', url: '/_sandpay/pay/airpay/AP-1', payload: 'method=wallet&wallet=paytm&outcome=success', headers: payForm });
    const f = hiddenFields(done.body);
    expect(f).toMatchObject({ TRANSACTIONID: 'AP-1', AMOUNT: '499.00', TRANSACTIONSTATUS: '200', CHMOD: 'ppc' });
    expect(f.ap_SecureHash).toBe(secureHash({ TRANSACTIONID: 'AP-1', APTRANSACTIONID: f.APTRANSACTIONID ?? '', AMOUNT: '499.00', TRANSACTIONSTATUS: '200', MESSAGE: 'Success' }, DEMO));
    expect(xmlField(await verify('AP-1'), 'TRANSACTIONSTATUS')).toBe('200');
  });

  it('rejects bad private keys, checksums and duplicates', async () => {
    const { pay, post } = await buildTestApp();
    expect((await post('/pay/index.php', { mercid: DEMO.mercid, orderid: 'X', amount: '1.00', buyerEmail: 'a', buyerPhone: '1', buyerFirstName: 'a', buyerLastName: 'b', privatekey: 'bad', checksum: 'bad' })).json()).toMatchObject({ message: 'Invalid private key' });
    expect((await pay('AP-2', { amount: '0.50' })).json()).toMatchObject({ success: 'false' });
    await pay('AP-3');
    expect((await pay('AP-3')).json()).toMatchObject({ message: 'Duplicate orderid' });
  });
});

describe('Airpay refunds', () => {
  it('refunds and lists the refund in verify', async () => {
    const { app, pay, verify, refund, engine } = await buildTestApp();
    await pay('AP-R');
    await app.inject({ method: 'POST', url: '/_sandpay/pay/airpay/AP-R', payload: 'method=upi&outcome=success', headers: payForm });
    const apId = xmlField(await verify('AP-R'), 'APTRANSACTIONID') ?? '';
    expect((await refund(apId, '99.00', 'APR-1')).json()).toMatchObject({ success: 'true', transactions: [{ message: 'Refund Initiated' }] });
    expect(xmlField(await verify('AP-R'), 'STATUS')).toBe('Refund Initiated');
    engine.advanceTime(5_000);
    expect(xmlField(await verify('AP-R'), 'STATUS')).toBe('Refunded');
  });
});
