// The PhonePe shop against a real SandPay, without a browser: posting the hosted page's
// form stands in for the customer choosing an outcome.
import { createSandPay } from '@sandpay/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPhonePeShop } from './phonepe.js';

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

async function start() {
  const sandpay = await createSandPay({ port: 0 }, { dashboardDir: null });
  const sandpayUrl = await sandpay.listen();
  servers.push(() => sandpay.close());
  const shop = createPhonePeShop({ SANDPAY_URL: sandpayUrl });
  const http = await new Promise((resolve) => {
    const s = shop.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(() => new Promise((resolve) => http.close(resolve)));
  const shopUrl = `http://127.0.0.1:${http.address().port}`;
  sandpay.webhookTargets.push({ id: 'shop', url: `${shopUrl}/webhooks/phonepe`, secret: 'merchant:callback-pass', events: null, gateway: 'phonepe' });
  return { sandpay, shop, shopUrl };
}

/** Checkout, pay on the hosted page, and follow the redirect back to the shop. */
async function buy({ shopUrl }, outcome) {
  const checkout = await fetch(`${shopUrl}/checkout`, { method: 'POST', redirect: 'manual' });
  expect(checkout.status).toBe(303);
  const payPage = checkout.headers.get('location');
  const paid = await fetch(payPage, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ method: 'upi', outcome }), redirect: 'manual' });
  const back = new URL(paid.headers.get('location'));
  expect(`${back.origin}${back.pathname}`).toBe(`${shopUrl}/return`);
  const page = await (await fetch(back)).text();
  return { orderId: back.searchParams.get('order'), page };
}

const status = async (shopUrl, id) => (await fetch(`${shopUrl}/api/orders/${id}`)).json();

describe('PhonePe example shop', () => {
  it('confirms a successful payment with the status API after the redirect', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'success');
    expect(page).toContain('Payment received');
    expect((await status(env.shopUrl, orderId)).status).toBe('paid');
  });

  it('reports a failed payment and keeps it failed', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'insufficient_funds');
    expect(page).toContain('Payment failed');
    expect((await status(env.shopUrl, orderId)).status).toBe('failed');
  });

  it('leaves a pending payment open instead of guessing', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'pending');
    expect(page).toContain('Payment pending');
    expect((await status(env.shopUrl, orderId)).status).toBe('created');
  });

  it('records the verified webhook for the order', async () => {
    const env = await start();
    const { orderId } = await buy(env, 'success');
    await env.sandpay.tick();
    await vi.waitFor(async () => expect((await status(env.shopUrl, orderId)).events).toEqual(['checkout.order.completed']), { timeout: 5000 });
  });

  it('rejects a webhook without the right authorization', async () => {
    const env = await start();
    const response = await fetch(`${env.shopUrl}/webhooks/phonepe`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'forged' }, body: JSON.stringify({ event: 'checkout.order.completed', payload: { merchantOrderId: 'x', state: 'COMPLETED' } }) });
    expect(response.status).toBe(401);
  });
});
