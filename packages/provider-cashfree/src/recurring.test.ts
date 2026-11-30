import type { AnyEvent } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from './test-helpers.ts';
import { cashfreeWebhookFormat } from './webhook-format.ts';

const form = { 'content-type': 'application/x-www-form-urlencoded' };

describe('Cashfree subscriptions', () => {
  const subscription = (id: string, extra: object = {}) => ({
    subscription_id: id,
    customer_details: { customer_name: 'Asha', customer_email: 'asha@example.com', customer_phone: '9876543210' },
    plan_details: { plan_name: 'Course EMI', plan_type: 'ON_DEMAND', plan_max_amount: 5000, plan_interval_type: 'MONTH', plan_intervals: 1 },
    authorization_details: { authorization_amount: 1, payment_methods: ['upi'] },
    subscription_meta: { return_url: 'http://localhost:3000/cf/sub/return' },
    ...extra,
  });

  it('authorises, charges, pauses and cancels a subscription', async () => {
    const { api, app } = await buildTestApp();
    const created = (await api('POST', '/subscriptions', subscription('SUB-1'))).json<{ subscription_status: string; sandpay_authorization_url: string }>();
    expect(created.subscription_status).toBe('INITIALIZED');
    expect((await api('POST', '/subscriptions/pay', { subscription_id: 'SUB-1', payment_id: 'P0', payment_amount: 100 })).json()).toMatchObject({ message: /not ACTIVE/ });
    const done = await app.inject({ method: 'POST', url: new URL(created.sandpay_authorization_url).pathname, payload: 'method=upi&vpa=asha@okhdfc&outcome=success', headers: form });
    expect(done.headers.location).toBe('http://localhost:3000/cf/sub/return');
    expect((await api('GET', '/subscriptions/SUB-1')).json()).toMatchObject({ subscription_status: 'ACTIVE', authorization_details: { authorization_status: 'ACTIVE', upi_id: 'asha@okhdfc' } });
    expect((await api('POST', '/subscriptions/pay', { subscription_id: 'SUB-1', payment_id: 'P1', payment_amount: 4999, payment_type: 'CHARGE' })).json()).toMatchObject({ payment_status: 'SUCCESS', payment_amount: 4999 });
    expect((await api('POST', '/subscriptions/pay', { subscription_id: 'SUB-1', payment_id: 'P2', payment_amount: 10.51 })).json()).toMatchObject({ payment_status: 'FAILED' });
    expect((await api('POST', '/subscriptions/pay', { subscription_id: 'SUB-1', payment_id: 'P3', payment_amount: 6000 })).statusCode).toBe(400);
    expect((await api('GET', '/subscriptions/SUB-1/payments/P1')).json()).toMatchObject({ payment_status: 'SUCCESS' });
    expect((await api('POST', '/subscriptions/SUB-1/manage', { action: 'PAUSE' })).json()).toMatchObject({ subscription_status: 'ON_HOLD' });
    expect((await api('POST', '/subscriptions/SUB-1/manage', { action: 'ACTIVATE' })).json()).toMatchObject({ subscription_status: 'ACTIVE' });
    expect((await api('POST', '/subscriptions/SUB-1/manage', { action: 'CANCEL' })).json()).toMatchObject({ subscription_status: 'CANCELLED' });
  });

  it('rejects duplicates and plan ids', async () => {
    const { api } = await buildTestApp();
    await api('POST', '/subscriptions', subscription('SUB-2'));
    expect((await api('POST', '/subscriptions', subscription('SUB-2'))).statusCode).toBe(409);
    expect((await api('POST', '/subscriptions', subscription('SUB-3', { plan_details: { plan_id: 'plan_1' } }))).statusCode).toBe(400);
  });
});

describe('Cashfree payment links', () => {
  it('creates, pays and reports a link', async () => {
    const { api, app } = await buildTestApp();
    const link = (await api('POST', '/links', { link_id: 'LINK-1', link_amount: 250, link_currency: 'INR', link_purpose: 'Workshop seat', customer_details: { customer_phone: '9876543210' }, link_meta: { return_url: 'http://localhost:3000/cf/link?order_id={order_id}' } })).json<{ link_url: string; link_status: string }>();
    expect(link.link_status).toBe('ACTIVE');
    const done = await app.inject({ method: 'POST', url: new URL(link.link_url).pathname, payload: 'method=card&outcome=success', headers: form });
    expect(done.headers.location).toBe('http://localhost:3000/cf/link?order_id=LINK-1');
    expect((await api('GET', '/links/LINK-1')).json()).toMatchObject({ link_status: 'PAID', link_amount_paid: 250 });
    expect((await api('GET', '/links/LINK-1/orders')).json()).toMatchObject([{ order_status: 'PAID' }]);
    expect((await api('POST', '/links/LINK-1/cancel')).statusCode).toBe(400);
  });

  it('cancels an unpaid link', async () => {
    const { api, app } = await buildTestApp();
    const link = (await api('POST', '/links', { link_id: 'LINK-2', link_amount: 99, link_purpose: 'x', customer_details: { customer_phone: '9876543210' } })).json<{ link_url: string }>();
    expect((await api('POST', '/links/LINK-2/cancel')).json()).toMatchObject({ link_status: 'CANCELLED' });
    expect((await app.inject(new URL(link.link_url).pathname)).statusCode).toBe(404);
  });
});

describe('Cashfree recurring webhooks', () => {
  it('sends subscription and link events instead of payment events', async () => {
    const { engine, api, app } = await buildTestApp();
    const format = cashfreeWebhookFormat(engine, () => 'http://localhost:4010');
    const names: string[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) names.push(m.name);
    });
    const created = (await api('POST', '/subscriptions', { subscription_id: 'SUB-W', customer_details: { customer_phone: '9876543210' }, plan_details: { plan_max_amount: 100 } })).json<{ sandpay_authorization_url: string }>();
    await app.inject({ method: 'POST', url: new URL(created.sandpay_authorization_url).pathname, payload: 'method=upi&outcome=success', headers: form });
    await api('POST', '/subscriptions/pay', { subscription_id: 'SUB-W', payment_id: 'PW', payment_amount: 50 });
    expect(names).toEqual(['SUBSCRIPTION_STATUS_CHANGED', 'SUBSCRIPTION_PAYMENT_SUCCESS']);
  });
});
