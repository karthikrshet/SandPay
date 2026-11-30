import type { AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from './test-helpers.ts';
import { phonepeWebhookFormat } from './webhook-format.ts';

const form = { 'content-type': 'application/x-www-form-urlencoded' };
const setup = (merchantOrderId: string, subscription: string, extra: object = {}) => ({
  merchantOrderId,
  amount: 100,
  paymentFlow: { type: 'SUBSCRIPTION_SETUP', merchantSubscriptionId: subscription, authWorkflowType: 'TRANSACTION', amountType: 'VARIABLE', maxAmount: 99_900, frequency: 'ON_DEMAND', merchantUrls: { redirectUrl: 'http://localhost:3000/pp/autopay' }, ...extra },
});
const notify = (merchantOrderId: string, subscription: string, amount = 49_900) => ({ merchantOrderId, amount, paymentFlow: { type: 'SUBSCRIPTION_REDEMPTION', merchantSubscriptionId: subscription, redemptionRetryStrategy: 'STANDARD', autoDebit: false } });

describe('PhonePe Autopay', () => {
  it('sets up a mandate, notifies, waits 24 hours and redeems', async () => {
    const { api, app, engine } = await buildTestApp();
    const names: string[] = [];
    const format = phonepeWebhookFormat(engine, 'MID');
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) names.push(m.name);
    });
    const created = (await api('POST', '/subscriptions/v2/setup', setup('SETUP-1', 'MS-1'))).json<{ redirectUrl: string; state: string }>();
    expect(created.state).toBe('PENDING');
    const done = await app.inject({ method: 'POST', url: new URL(created.redirectUrl).pathname, payload: 'method=upi&vpa=asha@ybl&outcome=success', headers: form });
    expect(done.headers.location).toBe('http://localhost:3000/pp/autopay');
    expect((await api('GET', '/subscriptions/v2/MS-1/status')).json()).toMatchObject({ state: 'ACTIVE', amountType: 'VARIABLE', maxAmount: 99_900, frequency: 'ON_DEMAND' });
    expect((await api('GET', '/subscriptions/v2/order/SETUP-1/status')).json()).toMatchObject({ state: 'COMPLETED', paymentFlow: { type: 'SUBSCRIPTION_SETUP' } });
    expect((await api('POST', '/subscriptions/v2/notify', notify('RD-1', 'MS-1'))).json()).toMatchObject({ state: 'NOTIFIED' });
    expect((await api('POST', '/subscriptions/v2/redeem', { merchantOrderId: 'RD-1' })).json()).toMatchObject({ code: 'REDEMPTION_NOT_ALLOWED' });
    engine.advanceTime(86_400_000);
    expect((await api('POST', '/subscriptions/v2/redeem', { merchantOrderId: 'RD-1' })).json()).toMatchObject({ state: 'COMPLETED' });
    expect((await api('GET', '/subscriptions/v2/order/RD-1/status')).json()).toMatchObject({ state: 'COMPLETED', amount: 49_900, paymentFlow: { type: 'SUBSCRIPTION_REDEMPTION', merchantSubscriptionId: 'MS-1' } });
    expect((await api('POST', '/subscriptions/v2/redeem', { merchantOrderId: 'RD-1' })).statusCode).toBe(400);
    expect(names).toEqual(['subscription.setup.order.completed', 'subscription.redemption.order.completed']);
  });

  it('rejects debits above maxAmount and after cancellation', async () => {
    const { api, app } = await buildTestApp();
    const created = (await api('POST', '/subscriptions/v2/setup', setup('SETUP-2', 'MS-2'))).json<{ redirectUrl: string }>();
    await app.inject({ method: 'POST', url: new URL(created.redirectUrl).pathname, payload: 'method=upi&outcome=success', headers: form });
    expect((await api('POST', '/subscriptions/v2/notify', notify('RD-2', 'MS-2', 100_000))).statusCode).toBe(400);
    expect((await api('POST', '/subscriptions/v2/MS-2/cancel')).statusCode).toBe(204);
    expect((await api('GET', '/subscriptions/v2/MS-2/status')).json()).toMatchObject({ state: 'CANCELLED', cancelledBy: 'MERCHANT' });
    expect((await api('POST', '/subscriptions/v2/notify', notify('RD-3', 'MS-2'))).json()).toMatchObject({ message: /CANCELLED/ });
    expect((await api('POST', '/subscriptions/v2/setup', setup('SETUP-3', 'MS-2'))).statusCode).toBe(400);
  });
});
