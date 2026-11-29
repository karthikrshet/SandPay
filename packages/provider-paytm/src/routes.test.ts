import { describe, expect, it } from 'vitest';
import { verifySignature } from './checksum.ts';
import { buildTestApp, DEMO, MID } from './test-helpers.ts';

const form = (fields: Record<string, string>) => ({ payload: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const hidden = (html: string) => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', (m[2] ?? '').replace(/&amp;/g, '&')]));

describe('Paytm initiateTransaction', () => {
  it('returns a txnToken with a signed response head', async () => {
    const { signed } = await buildTestApp();
    const body = { requestType: 'Payment', mid: MID, orderId: 'ORD_1', txnAmount: { value: '1.00', currency: 'INR' }, userInfo: { custId: 'C1' } };
    const res = (await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=ORD_1`, body)).json<{ head: { signature: string }; body: { resultInfo: { resultCode: string }; txnToken: string } }>();
    expect(res.body.resultInfo.resultCode).toBe('0000');
    expect(res.body.txnToken).toMatch(/^[0-9a-f]{48}$/);
    expect(verifySignature(JSON.stringify(res.body), DEMO.secret, res.head.signature)).toBe(true);
  });

  it('rejects bad checksums, duplicates, bad amounts and mismatched query params', async () => {
    const { signed, initiate } = await buildTestApp();
    const body = { requestType: 'Payment', mid: MID, orderId: 'ORD_2', txnAmount: { value: '1.00' }, userInfo: { custId: 'C1' } };
    expect((await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=ORD_2`, body, 'forged')).json()).toMatchObject({ body: { resultInfo: { resultCode: '2005' } } });
    await initiate('ORD_3');
    expect((await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=ORD_3`, { ...body, orderId: 'ORD_3' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '325' } } });
    expect((await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=ORD_4`, { ...body, orderId: 'ORD_4', txnAmount: { value: '0.10' } })).json()).toMatchObject({ body: { resultInfo: { resultCode: '1009' } } });
    expect((await signed(`/theia/api/v1/initiateTransaction?mid=${MID}&orderId=OTHER`, { ...body, orderId: 'ORD_5' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '1007' } } });
    expect((await signed(`/theia/api/v1/initiateTransaction?mid=NOPE&orderId=ORD_6`, { ...body, mid: 'NOPE', orderId: 'ORD_6' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '2006' } } });
  });
});

describe('Paytm checkout flow', () => {
  it('shows the page, posts a signed callback, then reports status', async () => {
    const { app, initiate, signed } = await buildTestApp();
    const token = await initiate('ORD_F');
    const show = await app.inject(`/theia/api/v1/showPaymentPage?mid=${MID}&orderId=ORD_F&txnToken=${token}`);
    expect(show.headers.location).toBe(`/_sandpay/pay/paytm/${token}`);
    expect((await app.inject(`/_sandpay/pay/paytm/${token}`)).body).toContain('Paytm sandbox');
    const done = await app.inject({ method: 'POST', url: `/_sandpay/pay/paytm/${token}`, ...form({ method: 'wallet', wallet: 'paytm', outcome: 'success' }) });
    expect(done.body).toContain('action="http://localhost:3000/paytm/callback"');
    const params = hidden(done.body);
    expect(params).toMatchObject({ ORDERID: 'ORD_F', STATUS: 'TXN_SUCCESS', RESPCODE: '01', PAYMENTMODE: 'PPI', TXNAMOUNT: '1.00' });
    expect(verifySignature(params, DEMO.secret, params.CHECKSUMHASH)).toBe(true);

    const status = (await signed('/v3/order/status', { mid: MID, orderId: 'ORD_F' })).json<{ body: { resultInfo: { resultStatus: string }; txnId: string } }>();
    expect(status.body.resultInfo.resultStatus).toBe('TXN_SUCCESS');
    expect(status.body.txnId).toBe(params.TXNID);
  });

  it('accepts showPaymentPage as a form post and rejects bad tokens', async () => {
    const { app, initiate } = await buildTestApp();
    const token = await initiate('ORD_P');
    const post = await app.inject({ method: 'POST', url: `/theia/api/v1/showPaymentPage?mid=${MID}&orderId=ORD_P`, ...form({ txnToken: token }) });
    expect(post.statusCode).toBe(303);
    expect((await app.inject(`/theia/api/v1/showPaymentPage?mid=${MID}&orderId=ORD_P&txnToken=nope`)).statusCode).toBe(400);
  });

  it('reports unknown orders and orders without an attempt', async () => {
    const { signed, initiate } = await buildTestApp();
    expect((await signed('/v3/order/status', { mid: MID, orderId: 'NOPE' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '334' } } });
    await initiate('ORD_W');
    expect((await signed('/v3/order/status', { mid: MID, orderId: 'ORD_W' })).json()).toMatchObject({ body: { resultInfo: { resultStatus: 'PENDING', resultCode: '402' } } });
  });
});

describe('Paytm refunds', () => {
  it('applies refunds and reports their status', async () => {
    const { app, initiate, signed, engine } = await buildTestApp();
    const token = await initiate('ORD_R');
    await app.inject({ method: 'POST', url: `/_sandpay/pay/paytm/${token}`, ...form({ method: 'upi', outcome: 'success' }) });
    const { body } = (await signed('/v3/order/status', { mid: MID, orderId: 'ORD_R' })).json<{ body: { txnId: string } }>();
    const apply = await signed('/refund/apply', { mid: MID, txnType: 'REFUND', orderId: 'ORD_R', txnId: body.txnId, refId: 'REF_1', refundAmount: '0.50' });
    expect(apply.json()).toMatchObject({ body: { resultInfo: { resultStatus: 'PENDING', resultCode: '601' }, refId: 'REF_1', refundAmount: '0.50' } });
    expect((await signed('/refund/apply', { mid: MID, txnType: 'REFUND', orderId: 'ORD_R', txnId: body.txnId, refId: 'REF_1', refundAmount: '0.10' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '617' } } });
    expect((await signed('/v2/refund/status', { mid: MID, orderId: 'ORD_R', refId: 'REF_1' })).json()).toMatchObject({ body: { resultInfo: { resultStatus: 'PENDING' } } });
    engine.advanceTime(5_000);
    expect((await signed('/v2/refund/status', { mid: MID, orderId: 'ORD_R', refId: 'REF_1' })).json()).toMatchObject({ body: { resultInfo: { resultStatus: 'TXN_SUCCESS', resultCode: '10' } } });
  });

  it('rejects refunds for unknown transactions', async () => {
    const { signed } = await buildTestApp();
    expect((await signed('/refund/apply', { mid: MID, txnType: 'REFUND', orderId: 'X', txnId: '1', refId: 'R', refundAmount: '1.00' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '334' } } });
    expect((await signed('/v2/refund/status', { mid: MID, orderId: 'X', refId: 'R' })).json()).toMatchObject({ body: { resultInfo: { resultCode: '631' } } });
  });
});
