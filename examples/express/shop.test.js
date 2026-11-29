// The example shop against a real SandPay, without a browser: the checkout API call
// stands in for clicking a scenario button.
import { createSandPay } from '@sandpay/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShop } from './server.js';

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

async function start(sandpayConfig = {}) {
  const sandpay = await createSandPay({ port: 0, ...sandpayConfig });
  const sandpayUrl = await sandpay.listen();
  servers.push(() => sandpay.close());
  const shop = createShop({ SANDPAY_URL: sandpayUrl });
  const http = await new Promise((resolve) => {
    const s = shop.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(() => new Promise((resolve) => http.close(resolve)));
  const shopUrl = `http://127.0.0.1:${http.address().port}`;
  sandpay.webhookTargets.push({ id: 'shop', url: `${shopUrl}/webhooks`, secret: 'sandpay_webhook_secret' });
  return { sandpay, sandpayUrl, shop, shopUrl };
}

async function buy({ sandpayUrl, shopUrl }, scenario) {
  const order = await (await fetch(`${shopUrl}/api/orders`, { method: 'POST' })).json();
  const result = await (
    await fetch(`${sandpayUrl}/_sandpay/checkout/pay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: shopUrl },
      body: JSON.stringify({ key_id: order.key, order_id: order.order_id, method: 'upi', scenario }),
    })
  ).json();
  return { order, result };
}

const verify = async (shopUrl, result) => (await fetch(`${shopUrl}/api/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(result) })).json();
const status = async (shopUrl, orderId) => (await fetch(`${shopUrl}/api/orders/${orderId}`)).json();

describe('example shop', () => {
  it('verifies the checkout signature and fulfils on the capture webhook', async () => {
    const env = await start();
    const { order, result } = await buy(env, 'success');
    expect(await verify(env.shopUrl, result)).toEqual({ verified: true });
    await vi.waitFor(async () => expect((await status(env.shopUrl, order.order_id)).status).toBe('fulfilled'), { timeout: 5000 });
    expect((await status(env.shopUrl, order.order_id)).events).toEqual(['payment.authorized', 'payment.captured', 'order.paid']);
  });

  it('rejects a tampered signature', async () => {
    const env = await start();
    const { result } = await buy(env, 'success');
    expect(await verify(env.shopUrl, { ...result, razorpay_signature: '0'.repeat(64) })).toEqual({ verified: false });
  });

  it('does not fulfil an authorized-but-uncaptured payment', async () => {
    const env = await start();
    const { order } = await buy(env, 'authorize_only');
    await vi.waitFor(async () => expect((await status(env.shopUrl, order.order_id)).events).toEqual(['payment.authorized']), { timeout: 5000 });
    expect((await status(env.shopUrl, order.order_id)).status).toBe('created');
  });

  it('ignores duplicate webhook deliveries', async () => {
    const env = await start({ faults: { duplicateRate: 1 } });
    const { order } = await buy(env, 'insufficient_funds');
    await vi.waitFor(() => expect(env.sandpay.dispatcher.list().filter((d) => d.status === 'delivered')).toHaveLength(2), { timeout: 5000 });
    expect((await status(env.shopUrl, order.order_id)).events).toEqual(['payment.failed']);
  });
});
