// Dashboard API for the multi-gateway features: gateway list, chaos presets per order,
// resolving pending payments, the simulator odds and per-gateway webhook targets.
import { afterEach, describe, expect, it } from 'vitest';
import { createSandPay, type SandPay } from '../app.ts';
import { AVAILABLE_GATEWAYS } from '../gateways.ts';

let sandpay: SandPay | null = null;
afterEach(async () => {
  await sandpay?.close();
  sandpay = null;
});

const setup = async () => {
  sandpay = await createSandPay({ seed: 'admin-gw' }, { dashboardDir: null, adminToken: 'tok', send: () => Promise.resolve({ statusCode: 200, responseBody: '', latencyMs: 1 }) });
  const { app, engine } = sandpay;
  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => {
    const r = await app.inject({ method, url: `/_sandpay/api${url}`, headers: { authorization: 'Bearer tok' }, ...(payload !== undefined && { payload: payload as object }) });
    return { status: r.statusCode, body: r.json<Record<string, unknown>>() };
  };
  return { engine, call, sandpay };
};

describe('admin gateways API', () => {
  it('lists gateways with counts and labels', async () => {
    const { engine, call } = await setup();
    engine.createOrder({ amount: 100, gateway: 'phonepe' });
    const { body } = await call('GET', '/gateways');
    expect(body.items).toContainEqual({ id: 'phonepe', basePath: '/apis/pg-sandbox', label: 'PhonePe', status: 'up', orders: 1, payments: 0 });
    expect((body.items as unknown[]).length).toBe(AVAILABLE_GATEWAYS().length);
  });

  it('filters orders and payments by gateway and shows gateway and chaos', async () => {
    const { engine, call } = await setup();
    const cf = engine.createOrder({ amount: 100, gateway: 'cashfree', meta: { chaos: 'pending' } });
    engine.createOrder({ amount: 100 });
    engine.attemptPayment({ orderId: cf.id, method: 'paylater', provider: 'simpl', outcome: { kind: 'pending' } });
    const orders = (await call('GET', '/orders?gateway=cashfree')).body.items as { id: string; gateway: string; chaos: string }[];
    expect(orders).toEqual([expect.objectContaining({ id: cf.id, gateway: 'cashfree', chaos: 'pending' })]);
    const payments = (await call('GET', '/payments?gateway=cashfree')).body.items as { gateway: string; provider: string }[];
    expect(payments[0]).toMatchObject({ gateway: 'cashfree', provider: 'simpl' });
  });

  it('sets and clears chaos presets', async () => {
    const { engine, call } = await setup();
    const order = engine.createOrder({ amount: 100, gateway: 'paytm' });
    expect((await call('GET', '/chaos/presets')).body.items).toHaveLength(9);
    expect((await call('PUT', `/orders/${order.id}/chaos`, { preset: 'status_timeout' })).body).toMatchObject({ order: { chaos: 'status_timeout' } });
    expect(engine.getOrder(order.id).meta?.chaos).toBe('status_timeout');
    expect((await call('PUT', `/orders/${order.id}/chaos`, { preset: 'meteor' })).status).toBe(400);
    await call('PUT', `/orders/${order.id}/chaos`, { preset: null });
    expect(engine.getOrder(order.id).meta).toBeUndefined();
  });

  it('resolves pending payments by hand', async () => {
    const { engine, call } = await setup();
    const order = engine.createOrder({ amount: 100, gateway: 'phonepe' });
    const pending = engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'pending' } });
    expect((await call('POST', `/payments/${pending.id}/resolve`, { outcome: 'pending' })).status).toBe(400);
    expect((await call('POST', `/payments/${pending.id}/resolve`, { outcome: 'success' })).body).toMatchObject({ payment: { status: 'captured' } });
  });

  it('reads and updates the simulator odds', async () => {
    const { call, sandpay } = await setup();
    expect((await call('GET', '/simulator')).body).toEqual({ odds: null });
    expect((await call('PUT', '/simulator', { odds: { success: 0.8, pending: 0.1, failure: 0.1 } })).body).toEqual({ odds: { success: 0.8, pending: 0.1, failure: 0.1 } });
    expect(sandpay.odds()).toEqual({ success: 0.8, pending: 0.1, failure: 0.1 });
    expect((await call('PUT', '/simulator', { odds: { success: 0, pending: 0, failure: 0 } })).status).toBe(400);
  });

  it('stores per-gateway webhook targets and lists events per gateway', async () => {
    const { call, sandpay } = await setup();
    await call('PUT', '/webhooks/targets', [{ url: 'http://localhost:3000/pp', secret: 'u:p', gateway: 'phonepe' }]);
    expect(sandpay.webhookTargets[0]).toMatchObject({ gateway: 'phonepe' });
    const { body } = await call('GET', '/webhooks/targets');
    expect((body.eventsByGateway as Record<string, string[]>).cashfree).toContain('PAYMENT_SUCCESS_WEBHOOK');
    expect((await call('PUT', '/webhooks/targets', [{ url: 'http://localhost:3000/x', secret: 's', gateway: 'square' }])).status).toBe(400);
  });

  it('accepts connection-reset API faults', async () => {
    const { call } = await setup();
    expect((await call('PUT', '/api-faults', { resetRate: 0.5 })).body).toMatchObject({ resetRate: 0.5 });
  });
});
