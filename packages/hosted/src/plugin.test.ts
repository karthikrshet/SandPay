import { createEngine, createRandom, type Order } from '@sandpay/core';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { hostedAssets, registerHostedCheckout, sendResultPage } from './plugin.ts';

const setup = async (odds: { success: number; pending: number; failure: number } | null = null) => {
  const engine = createEngine({ seed: 'hosted' });
  const app = Fastify();
  const orders = new Map<string, Order>();
  await app.register(hostedAssets);
  await registerHostedCheckout(app, {
    gateway: 'cashfree',
    engine,
    resolve: (token) => {
      const order = orders.get(token);
      return order ? { order: engine.getOrder(order.id), reference: order.receipt ?? order.id } : null;
    },
    complete: ({ reply, payment }) => sendResultPage(reply, payment),
    odds: () => odds,
    random: createRandom('hosted-odds'),
  });
  const order = engine.createOrder({ amount: 1000, receipt: 'cf_1', gateway: 'cashfree' });
  orders.set('session_1', order);
  const pay = (body: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/_sandpay/pay/cashfree/session_1', payload: new URLSearchParams(body).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  return { app, engine, order, pay };
};

describe('hosted checkout routes', () => {
  it('serves the page with a strict CSP', async () => {
    const { app } = await setup();
    const res = await app.inject('/_sandpay/pay/cashfree/session_1');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.body).toContain('₹10.00');
  });

  it('answers 404 for unknown tokens', async () => {
    const { app } = await setup();
    expect((await app.inject('/_sandpay/pay/cashfree/nope')).statusCode).toBe(404);
  });

  it('serves the stylesheet and scripts', async () => {
    const { app } = await setup();
    for (const asset of ['pay.css', 'pay.js', 'autopost.js']) {
      const res = await app.inject(`/_sandpay/pay/assets/${asset}`);
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  it('captures a successful UPI payment', async () => {
    const { pay, engine, order } = await setup();
    const res = await pay({ method: 'upi', outcome: 'success', vpa: 'karthik@ybl' });
    expect(res.body).toContain('Payment successful');
    expect(engine.getOrder(order.id).status).toBe('paid');
    expect(engine.listPayments()[0]).toMatchObject({ method: 'upi', vpa: 'karthik@ybl', gateway: 'cashfree' });
  });

  it('applies magic values and leaves pending payments pending', async () => {
    const { pay, engine } = await setup();
    const res = await pay({ method: 'upi', outcome: 'success', vpa: 'pending@sandpay' });
    expect(res.body).toContain('Payment pending');
    expect(engine.listPayments()[0]?.status).toBe('created');
  });

  it('records failures with a reason', async () => {
    const { pay, engine } = await setup();
    await pay({ method: 'card', outcome: 'success', card_number: '4000000000000002' });
    expect(engine.listPayments()[0]?.error?.reason).toBe('insufficient_funds');
  });

  it('re-renders the page for an invalid UPI ID', async () => {
    const { pay, engine } = await setup();
    const res = await pay({ method: 'upi', vpa: 'not a vpa' });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('role="alert"');
    expect(engine.listPayments()).toEqual([]);
  });

  it('uses the simulator odds for the Auto outcome', async () => {
    const { pay, engine } = await setup({ success: 0, pending: 0, failure: 1 });
    await pay({ method: 'netbanking', outcome: 'auto', bank: 'SBIN' });
    expect(engine.listPayments()[0]).toMatchObject({ status: 'failed', bank: 'SBIN' });
  });

  it('refuses to charge an order that is already paid', async () => {
    const { pay } = await setup();
    await pay({ method: 'upi', outcome: 'success' });
    const again = await pay({ method: 'upi', outcome: 'success' });
    expect(again.statusCode).toBe(409);
  });
});

describe('chaos presets on the pay page', () => {
  it('holds payments back as pending for pending and late_success', async () => {
    for (const chaos of ['pending', 'late_success']) {
      const { pay, engine, order } = await setup();
      engine.updateOrderMeta(order.id, { chaos });
      await pay({ method: 'upi', outcome: 'success' });
      expect(engine.listPayments()[0]?.status).toBe('created');
    }
  });

  it('schedules late_success payments to succeed later', async () => {
    const { pay, engine, order } = await setup();
    engine.updateOrderMeta(order.id, { chaos: 'late_success' });
    await pay({ method: 'upi', outcome: 'success' });
    expect(Number(engine.listPayments()[0]?.notes.sandpay_resolve_at)).toBe(engine.now() + 30);
    expect(engine.listPayments()[0]?.notes.sandpay_resolve_outcome).toBe('success');
  });

  it('still lets the customer cancel a held-back payment', async () => {
    const { pay, engine, order } = await setup();
    engine.updateOrderMeta(order.id, { chaos: 'pending' });
    await pay({ method: 'upi', outcome: 'cancelled' });
    expect(engine.listPayments()[0]?.error?.reason).toBe('payment_cancelled');
  });

  it('races a second, authorized-only payment for double_payment', async () => {
    const { pay, engine, order } = await setup();
    engine.updateOrderMeta(order.id, { chaos: 'double_payment' });
    await pay({ method: 'card', outcome: 'success' });
    expect(engine.listPayments({ orderId: order.id }).map((p) => p.status).sort()).toEqual(['authorized', 'captured']);
    expect(engine.getOrder(order.id).status).toBe('paid');
  });
});

describe('every payment method on the pay page', () => {
  it('records the details of each method', async () => {
    const cases: [Record<string, string>, Record<string, unknown>][] = [
      [{ method: 'upi', upi_flow: 'collect', vpa: 'k1@okicici' }, { method: 'upi', upiFlow: 'collect', vpa: 'k1@okicici' }],
      [{ method: 'card', card_network: 'RuPay', card_type: 'debit', card_number: '4111111111111111' }, { method: 'card', cardNetwork: 'RuPay', cardType: 'debit' }],
      [{ method: 'emi', emi_card_network: 'Visa', emi_months: '9' }, { method: 'emi', emiMonths: 9, cardType: 'credit' }],
      [{ method: 'netbanking', bank: 'SBIN' }, { method: 'netbanking', bank: 'SBIN' }],
      [{ method: 'wallet', wallet: 'amazonpay' }, { method: 'wallet', wallet: 'amazonpay' }],
      [{ method: 'cardless_emi', cardless_provider: 'zestmoney', cardless_months: '6' }, { method: 'cardless_emi', provider: 'zestmoney', emiMonths: 6 }],
      [{ method: 'paylater', paylater_provider: 'simpl' }, { method: 'paylater', provider: 'simpl' }],
      [{ method: 'bank_transfer', transfer_bank: 'ICIC', transfer_mode: 'NEFT' }, { method: 'bank_transfer', bank: 'ICIC', notes: { transfer_mode: 'NEFT' } }],
      [{ method: 'app', app_provider: 'cred' }, { method: 'app', provider: 'cred' }],
    ];
    for (const [form, expected] of cases) {
      const { pay, engine } = await setup();
      await pay({ outcome: 'success', ...form });
      expect(engine.listPayments()[0]).toMatchObject({ status: 'captured', ...expected });
    }
  });

  it('falls back to safe defaults for junk input', async () => {
    const { pay, engine } = await setup();
    await pay({ method: 'cash', outcome: 'success' });
    expect(engine.listPayments()[0]?.method).toBe('upi');
    const second = await setup();
    await second.pay({ method: 'emi', emi_months: '999', emi_card_type: 'gold' });
    expect(second.engine.listPayments()[0]).toMatchObject({ emiMonths: 3, cardType: 'credit' });
  });

  it('applies magic card numbers to EMI payments too', async () => {
    const { pay, engine } = await setup();
    await pay({ method: 'emi', outcome: 'success', emi_card_number: '4000000000000002' });
    expect(engine.listPayments()[0]?.error?.reason).toBe('insufficient_funds');
  });
});
