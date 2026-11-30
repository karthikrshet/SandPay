import { describe, expect, it } from 'vitest';
import { encrypt, toParams } from './crypto.ts';
import { buildTestApp, DEMO, hiddenFields, responseOf } from './test-helpers.ts';

describe('CCAvenue checkout', () => {
  it('decrypts encRequest, opens the pay page and returns an encrypted encResp', async () => {
    const { app, checkout, post, engine } = await buildTestApp();
    const start = await checkout('CC-1001');
    expect(start.statusCode).toBe(303);
    const page = start.headers.location ?? '';
    expect((await app.inject(page)).body).toContain('CCAvenue sandbox');
    const done = await post(page, { method: 'upi', outcome: 'success', vpa: 'asha@okicici' });
    expect(done.body).toContain('action="http://localhost:3000/ccavenue/response"');
    expect(hiddenFields(done.body).orderNo).toBe('CC-1001');
    expect(responseOf(done.body)).toMatchObject({ order_id: 'CC-1001', order_status: 'Success', payment_mode: 'Unified Payments', amount: '1500.00', merchant_param1: 'cart-7' });
    expect(engine.findOrderByReference('ccavenue', 'CC-1001')?.status).toBe('paid');
  });

  it('sends cancelled payments to cancel_url as Aborted', async () => {
    const { checkout, post } = await buildTestApp();
    const page = (await checkout('CC-1002')).headers.location ?? '';
    const done = await post(page, { method: 'card', outcome: 'cancelled' });
    expect(done.body).toContain('action="http://localhost:3000/ccavenue/cancel"');
    expect(responseOf(done.body).order_status).toBe('Aborted');
  });

  it('rejects a wrong working key, merchant id, duplicates and unsafe URLs', async () => {
    const { post, checkout } = await buildTestApp();
    const forged = await post('/transaction/transaction.do?command=initiateTransaction', { encRequest: encrypt(toParams({ order_id: 'X' }), 'WRONGKEY'), access_code: DEMO.id });
    expect(forged.statusCode).toBe(400);
    expect(forged.body).toContain('could not be decrypted');
    expect((await checkout('CC-1003', { merchant_id: 'OTHER' })).body).toContain('Invalid merchant id');
    await checkout('CC-1004');
    expect((await checkout('CC-1004')).body).toContain('Duplicate order id');
    expect((await checkout('CC-1005', { redirect_url: 'javascript:alert(1)' })).statusCode).toBe(400);
    expect((await post('/transaction/transaction.do?command=initiateTransaction', { encRequest: 'ab', access_code: 'NOPE' })).body).toContain('Invalid access code');
  });
});

describe('CCAvenue APIs', () => {
  it('tracks order status and refunds by reference number', async () => {
    const { checkout, post, api, engine } = await buildTestApp();
    const page = (await checkout('CC-2001')).headers.location ?? '';
    const reference = responseOf((await post(page, { method: 'netbanking', bank: 'HDFC', outcome: 'success' })).body).tracking_id ?? '';
    expect(await api('orderStatusTracker', { order_no: 'CC-2001' })).toMatchObject({ order_status: 'Successful', reference_no: reference, order_amt: 1500, status: 0 });
    expect(await api('refundOrder', { reference_no: reference, refund_amount: '500.00', refund_ref_no: 'R-1' })).toEqual({ refund_status: 0, reason: '', error_code: '' });
    expect(await api('refundOrder', { reference_no: reference, refund_amount: '1.00', refund_ref_no: 'R-1' })).toMatchObject({ refund_status: 1, reason: 'Duplicate refund_ref_no' });
    expect(await api('getRefundDetails', { reference_no: reference })).toMatchObject({ refund_Details: [{ refund_ref_no: 'R-1', refund_amt: 500, refund_status: 'Pending' }] });
    engine.advanceTime(5_000);
    expect(await api('orderStatusTracker', { reference_no: reference })).toMatchObject({ order_status: 'Shipped', refund_amt: 500 });
    expect(await api('getRefundDetails', { reference_no: reference })).toMatchObject({ refund_Details: [{ refund_status: 'Processed' }] });
  });

  it('reports unknown orders and bad commands', async () => {
    const { api } = await buildTestApp();
    expect(await api('orderStatusTracker', { order_no: 'NOPE' })).toMatchObject({ status: 1, error_desc: 'No record found' });
    expect(await api('explode', {})).toMatchObject({ failed: 'Invalid command explode' });
    expect(await api('refundOrder', { reference_no: '1', refund_amount: '1', refund_ref_no: 'r' })).toMatchObject({ refund_status: 1 });
  });
});
