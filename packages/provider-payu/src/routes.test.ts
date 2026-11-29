import { describe, expect, it } from 'vitest';
import { responseHash } from './hash.ts';
import { buildTestApp, DEMO, paymentForm } from './test-helpers.ts';

const hiddenFields = (html: string): Record<string, string> =>
  Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')]));

describe('PayU _payment', () => {
  it('accepts a correctly hashed form and redirects to the pay page', async () => {
    const { post, engine } = await buildTestApp();
    const res = await post('/_payment', paymentForm('TXN-1'));
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toMatch(/^\/_sandpay\/pay\/payu\/order_/);
    expect(engine.findOrderByReference('payu', 'TXN-1')).toMatchObject({ amount: 1000, gateway: 'payu' });
  });

  it('shows the PayU error page for a wrong hash, missing field or duplicate txnid', async () => {
    const { post } = await buildTestApp();
    const wrong = await post('/_payment', { ...paymentForm('TXN-2'), amount: '11.00' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body).toContain('incorrectly calculated hash');
    const missing = paymentForm('TXN-3');
    delete missing.phone;
    expect((await post('/_payment', missing)).body).toContain('Mandatory param phone is missing');
    await post('/_payment', paymentForm('TXN-4'));
    expect((await post('/_payment', paymentForm('TXN-4'))).body).toContain('Duplicate transaction ID');
    expect((await post('/_payment', paymentForm('TXN-5', { surl: 'javascript:alert(1)' }))).statusCode).toBe(400);
  });

  it('returns the customer to surl with a verifiable reverse hash', async () => {
    const { app, post } = await buildTestApp();
    const page = (await post('/_payment', paymentForm('TXN-6'))).headers.location ?? '';
    expect((await app.inject(page)).body).toContain('PayU sandbox');
    const done = await post(page, { method: 'upi', outcome: 'success', vpa: 'karthik@ybl' });
    expect(done.body).toContain('action="http://localhost:3000/payu/success"');
    const fields = hiddenFields(done.body);
    expect(fields).toMatchObject({ status: 'success', txnid: 'TXN-6', amount: '10.00', udf1: 'cart-7', mode: 'UPI' });
    expect(fields.hash).toBe(responseHash({ key: DEMO.id, txnid: 'TXN-6', amount: '10.00', productinfo: 'SandPay T-shirt', firstname: 'Karthik', email: 'k@example.com', udf1: 'cart-7', status: 'success' }, DEMO.secret));
  });

  it('sends failures to furl', async () => {
    const { post } = await buildTestApp();
    const page = (await post('/_payment', paymentForm('TXN-7'))).headers.location ?? '';
    const done = await post(page, { method: 'netbanking', outcome: 'bank_down', bank: 'SBIN' });
    expect(done.body).toContain('action="http://localhost:3000/payu/failure"');
    expect(hiddenFields(done.body)).toMatchObject({ status: 'failure', mode: 'NB' });
  });
});

describe('PayU postservice', () => {
  it('verifies payments, including unknown txnids', async () => {
    const { post, command } = await buildTestApp();
    const page = (await post('/_payment', paymentForm('TXN-V'))).headers.location ?? '';
    await post(page, { method: 'card', outcome: 'success' });
    const body = (await command('verify_payment', 'TXN-V|NOPE')).json<{ status: number; msg: string; transaction_details: Record<string, { status: string }> }>();
    expect(body.msg).toBe('1 out of 2 Transactions Fetched Successfully');
    expect(body.transaction_details['TXN-V']?.status).toBe('success');
    expect(body.transaction_details.NOPE?.status).toBe('Not Found');
  });

  it('refuses commands with a bad hash or key', async () => {
    const { command, post } = await buildTestApp();
    expect((await command('verify_payment', 'X', { hash: 'bad' })).json()).toEqual({ status: 0, msg: 'Invalid Hash.' });
    expect((await post('/merchant/postservice?form=2', { key: 'other', command: 'verify_payment', var1: 'X', hash: 'h' })).json()).toMatchObject({ msg: 'Invalid key' });
  });

  it('queues refunds and reports their status', async () => {
    const { post, command, engine } = await buildTestApp();
    const page = (await post('/_payment', paymentForm('TXN-R'))).headers.location ?? '';
    await post(page, { method: 'upi', outcome: 'success' });
    const { transaction_details } = (await command('verify_payment', 'TXN-R')).json<{ transaction_details: Record<string, { mihpayid: string }> }>();
    const mihpayid = transaction_details['TXN-R']?.mihpayid ?? '';
    const queued = (await command('cancel_refund_transaction', mihpayid, { var2: 'refund-1', var3: '4.00' })).json<{ status: number; msg: string; request_id: string }>();
    expect(queued).toMatchObject({ status: 1, msg: 'Refund Request Queued', error_code: 102 });
    expect((await command('cancel_refund_transaction', mihpayid, { var2: 'refund-1', var3: '1.00' })).json()).toMatchObject({ status: 0, msg: 'Token already used' });
    expect((await command('check_action_status', queued.request_id)).json()).toMatchObject({ status: 1, transaction_details: { [queued.request_id]: { [queued.request_id]: { status: 'queued', amount: '4.00' } } } });
    engine.advanceTime(5_000);
    expect((await command('check_action_status', queued.request_id)).json()).toMatchObject({ transaction_details: { [queued.request_id]: { [queued.request_id]: { status: 'success' } } } });
  });

  it('rejects refunds for unknown payments and over-refunds', async () => {
    const { post, command } = await buildTestApp();
    expect((await command('cancel_refund_transaction', '123', { var2: 't', var3: '1' })).json()).toMatchObject({ status: 0, msg: 'Invalid payuid' });
    const page = (await post('/_payment', paymentForm('TXN-O'))).headers.location ?? '';
    await post(page, { method: 'upi', outcome: 'success' });
    const mihpayid = (await command('verify_payment', 'TXN-O')).json<{ transaction_details: Record<string, { mihpayid: string }> }>().transaction_details['TXN-O']?.mihpayid ?? '';
    expect((await command('cancel_refund_transaction', mihpayid, { var2: 't2', var3: '50.00' })).json()).toMatchObject({ status: 0, error_code: 105 });
  });
});
