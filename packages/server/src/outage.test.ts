// Outage mode end to end: one gateway fails while the others keep working.
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { createSandPay, type SandPay } from './app.ts';

let sandpay: SandPay | null = null;
afterEach(async () => {
  await sandpay?.close();
  sandpay = null;
});

const CF = { 'x-client-id': DEMO_CREDENTIALS.cashfree.id, 'x-client-secret': DEMO_CREDENTIALS.cashfree.secret, 'x-api-version': '2023-08-01' };
const cfOrder = (id: string) => ({ order_id: id, order_amount: 10, order_currency: 'INR', customer_details: { customer_id: 'cust_1', customer_phone: '9999999999' } });
const RZP = { authorization: `Basic ${Buffer.from('rzp_test_SandPayDemo001:sandpay_demo_secret').toString('base64')}` };

const start = async (outages = {}) => {
  sandpay = await createSandPay({ seed: 'outage', outages }, { dashboardDir: null, adminToken: 'tok' });
  return sandpay;
};

describe('gateway outage mode', () => {
  it('fails every call to a gateway that is down, in its own error envelope', async () => {
    const { app } = await start({ cashfree: 'down' });
    const res = await app.inject({ method: 'POST', url: '/pg/orders', headers: CF, payload: cfOrder('o1') });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ type: 'api_error' });
    expect((await app.inject({ method: 'POST', url: '/v1/orders', headers: RZP, payload: { amount: 100, currency: 'INR' } })).statusCode).toBe(200);
  });

  it('refuses the pay page of a gateway that is down', async () => {
    const sp = await start();
    const { payment_session_id } = (await sp.app.inject({ method: 'POST', url: '/pg/orders', headers: CF, payload: cfOrder('o2') })).json<{ payment_session_id: string }>();
    sp.setOutage('cashfree', 'down');
    const page = await sp.app.inject(`/_sandpay/pay/cashfree/${payment_session_id}`);
    expect(page.statusCode).toBe(503);
    expect(page.body).toContain('cashfree is down');
    expect((await sp.app.inject('/_sandpay/pay/assets/pay.css')).statusCode).toBe(200);
    sp.setOutage('cashfree', 'up');
    expect((await sp.app.inject(`/_sandpay/pay/cashfree/${payment_session_id}`)).statusCode).toBe(200);
  });

  it('switches outages from the dashboard API and reports them', async () => {
    const sp = await start();
    const call = (method: 'GET' | 'PUT', url: string, payload?: object) => sp.app.inject({ method, url: `/_sandpay/api${url}`, headers: { authorization: 'Bearer tok' }, ...(payload && { payload }) });
    expect((await call('PUT', '/gateways/phonepe/outage', { mode: 'degraded' })).json()).toEqual({ id: 'phonepe', status: 'degraded' });
    const items = (await call('GET', '/gateways')).json<{ items: { id: string; status: string }[] }>().items;
    expect(items.find((g) => g.id === 'phonepe')?.status).toBe('degraded');
    expect(items.find((g) => g.id === 'cashfree')?.status).toBe('up');
    expect((await call('PUT', '/gateways/phonepe/outage', { mode: 'exploded' })).statusCode).toBe(400);
    expect((await call('PUT', '/gateways/nope/outage', { mode: 'down' })).statusCode).toBe(404);
  });

  it('rejects bad outage config', async () => {
    const { resolveConfig } = await import('./config.ts');
    expect(() => resolveConfig({ outages: { square: 'down' } as never })).toThrow(/unknown gateway/);
    expect(() => resolveConfig({ outages: { phonepe: 'broken' } as never })).toThrow(/up, degraded or down/);
  });
});
