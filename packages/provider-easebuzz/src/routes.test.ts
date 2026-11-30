import { describe, expect, it } from 'vitest';
import { apiHash, responseHash } from './hash.ts';
import { buildTestApp, DEMO, FIELDS, hiddenFields } from './test-helpers.ts';

describe('Easebuzz initiateLink and checkout', () => {
  it('returns an access key, serves the pay page and posts a signed result to surl', async () => {
    const { app, initiate, post } = await buildTestApp();
    const { status, data } = await initiate('EZ-1');
    expect(status).toBe(1);
    expect(data).toMatch(/^[0-9a-f]{64}$/);
    const redirect = await app.inject(`/pay/${data}`);
    expect(redirect.headers.location).toBe(`/_sandpay/pay/easebuzz/${data}`);
    expect((await app.inject(`/_sandpay/pay/easebuzz/${data}`)).body).toContain('Easebuzz sandbox');
    const done = await post(`/_sandpay/pay/easebuzz/${data}`, { method: 'emi', emi_months: '6', outcome: 'success' });
    expect(done.body).toContain('action="http://localhost:3000/ezb/success"');
    const fields = hiddenFields(done.body);
    expect(fields).toMatchObject({ status: 'success', mode: 'EMI', txnid: 'EZ-1', udf1: 'batch-7' });
    const f = FIELDS('EZ-1');
    expect(fields.hash).toBe(responseHash({ ...f, status: 'success' }, DEMO.secret));
  });

  it('sends failures to furl', async () => {
    const { initiate, post } = await buildTestApp();
    const { data } = await initiate('EZ-2');
    const done = await post(`/_sandpay/pay/easebuzz/${data}`, { method: 'upi', outcome: 'upi_pin' });
    expect(done.body).toContain('action="http://localhost:3000/ezb/failure"');
    expect(hiddenFields(done.body)).toMatchObject({ status: 'failure', error: 'Incorrect UPI PIN' });
  });

  it('rejects wrong hashes, bad phones, duplicates and unsafe URLs', async () => {
    const { initiate, post } = await buildTestApp();
    expect((await post('/payment/initiateLink', { ...FIELDS('EZ-3'), hash: 'bad' })).json()).toMatchObject({ status: 0, error_desc: expect.stringContaining('Hash mismatch') as unknown });
    expect(await initiate('EZ-4', { phone: '123' })).toMatchObject({ status: 0, error_desc: 'phone should be 10 digits' });
    await initiate('EZ-5');
    expect(await initiate('EZ-5')).toMatchObject({ status: 0, error_desc: 'Duplicate transaction id' });
    expect(await initiate('EZ-6', { surl: 'javascript:alert(1)' })).toMatchObject({ status: 0 });
  });
});

describe('Easebuzz transaction and refund APIs', () => {
  it('retrieves a transaction and refunds it', async () => {
    const { initiate, post, retrieve, engine } = await buildTestApp();
    const { data } = await initiate('EZ-R');
    await post(`/_sandpay/pay/easebuzz/${data}`, { method: 'card', outcome: 'success' });
    const txn = await retrieve('EZ-R');
    expect(txn.status).toBe(true);
    const easebuzzId = (txn.msg as Record<string, string>).easepayid ?? '';
    expect(txn.msg).toMatchObject({ status: 'success', txnid: 'EZ-R' });
    expect(txn.msg).not.toHaveProperty('hash');
    const refund = (await post('/transaction/v2/refund', { key: DEMO.id, merchant_refund_id: 'MR-1', easebuzz_id: easebuzzId, refund_amount: '100.00', hash: apiHash([DEMO.id, 'MR-1', easebuzzId, '100.00'], DEMO.secret) })).json<Record<string, unknown>>();
    expect(refund).toMatchObject({ status: true, refund_amount: 100, easebuzz_id: easebuzzId });
    const list = () => post('/refund/v1/retrieve', { key: DEMO.id, easebuzz_id: easebuzzId, hash: apiHash([DEMO.id, easebuzzId], DEMO.secret) }).then((r) => r.json<{ refunds: { refund_status: string }[] }>());
    expect((await list()).refunds[0]?.refund_status).toBe('accepted');
    engine.advanceTime(5_000);
    expect((await list()).refunds[0]?.refund_status).toBe('refunded');
  });

  it('rejects bad hashes and unknown transactions', async () => {
    const { post, retrieve } = await buildTestApp();
    expect(await retrieve('NOPE')).toMatchObject({ status: false, msg: 'Transaction not found' });
    expect((await post('/transaction/v1/retrieve', { key: DEMO.id, txnid: 'x', hash: 'bad' })).json()).toMatchObject({ msg: 'Hash mismatch' });
    expect((await post('/transaction/v2/refund', { key: DEMO.id, merchant_refund_id: 'm', easebuzz_id: 'E1', refund_amount: '1', hash: apiHash([DEMO.id, 'm', 'E1', '1'], DEMO.secret) })).json()).toMatchObject({ reason: 'Invalid easebuzz_id' });
  });
});
