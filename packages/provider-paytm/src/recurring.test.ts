import { describe, expect, it } from 'vitest';
import { buildTestApp, MID } from './test-helpers.ts';

const form = { 'content-type': 'application/x-www-form-urlencoded' };

describe('Paytm subscriptions', () => {
  it('creates, authorises, renews and cancels a subscription', async () => {
    const { app, signed } = await buildTestApp();
    const body = { requestType: 'NATIVE_SUBSCRIPTION', mid: MID, websiteName: 'WEBSTAGING', orderId: 'SUBORD-1', callbackUrl: 'http://localhost:3000/paytm/cb', subscriptionAmountType: 'VARIABLE', subscriptionMaxAmount: '999.00', subscriptionFrequencyUnit: 'MONTH', txnAmount: { value: '1.00', currency: 'INR' }, userInfo: { custId: 'CUST1' } };
    const created = (await signed(`/subscription/create?mid=${MID}&orderId=SUBORD-1`, body)).json<{ body: { txnToken: string; subscriptionId: string } }>().body;
    expect(created.subscriptionId).toMatch(/^\d{10}$/);
    const opened = await app.inject(`/theia/api/v1/showPaymentPage?mid=${MID}&orderId=SUBORD-1&txnToken=${created.txnToken}`);
    await app.inject({ method: 'POST', url: opened.headers.location ?? '', payload: 'method=upi&outcome=success', headers: form });
    expect((await signed('/subscription/checkStatus', { mid: MID, subsId: created.subscriptionId })).json()).toMatchObject({ body: { status: 'ACTIVE', subscriptionAmountType: 'VARIABLE', maxAmount: '999.00' } });
    expect((await signed('/subscription/renew', { mid: MID, orderId: 'RENEW-1', subscriptionId: created.subscriptionId, txnAmount: { value: '499.00', currency: 'INR' } })).json()).toMatchObject({ body: { resultInfo: { resultStatus: 'ACCEPTED' } } });
    expect((await signed('/v3/order/status', { mid: MID, orderId: 'RENEW-1' })).json()).toMatchObject({ body: { resultInfo: { resultStatus: 'TXN_SUCCESS' }, txnAmount: '499.00' } });
    expect((await signed('/subscription/renew', { mid: MID, orderId: 'RENEW-2', subscriptionId: created.subscriptionId, txnAmount: { value: '1000.00' } })).json()).toMatchObject({ body: { resultInfo: { resultCode: '1009' } } });
    expect((await signed('/subscription/cancel', { mid: MID, subsId: created.subscriptionId })).json()).toMatchObject({ body: { status: 'CLOSED' } });
    expect((await app.inject(`/_sandpay/pay/paytm/${created.txnToken}`)).statusCode).toBe(404);
  });
});

describe('Paytm payment links', () => {
  it('creates, pays and lists a link, and expires another', async () => {
    const { app, signed } = await buildTestApp();
    const link = (await signed('/link/create', { mid: MID, linkType: 'FIXED', linkName: 'Workshop', linkDescription: 'Seat booking', amount: 250, customerContact: { customerMobile: '9876543210' } })).json<{ body: { linkId: number; longUrl: string; isActive: boolean } }>().body;
    expect(link.isActive).toBe(true);
    await app.inject({ method: 'POST', url: new URL(link.longUrl).pathname, payload: 'method=card&outcome=success', headers: form });
    expect((await signed('/link/fetch', { mid: MID, linkId: link.linkId })).json()).toMatchObject({ body: { linkStatus: 'PAID', isActive: false } });
    expect((await signed('/link/fetchTransaction', { mid: MID, linkId: link.linkId })).json()).toMatchObject({ body: { orders: [{ orderStatus: 'SUCCESS', txnAmount: '250.00' }] } });
    const other = (await signed('/link/create', { mid: MID, linkName: 'Other', linkDescription: 'x', amount: '10.00' })).json<{ body: { linkId: number } }>().body;
    expect((await signed('/link/expire', { mid: MID, linkId: other.linkId })).json()).toMatchObject({ body: { linkStatus: 'EXPIRED' } });
    expect((await signed('/link/fetch', { mid: MID, linkId: 1 })).json()).toMatchObject({ body: { resultInfo: { resultCode: '404' } } });
  });
});
