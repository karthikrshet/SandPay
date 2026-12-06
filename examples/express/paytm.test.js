// The Paytm shop against a real SandPay, without a browser: the tests submit each
// auto-posting form the way the browser's script would.
import { createSandPay } from '@sandpay/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPaytmShop } from './paytm.js';

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

async function start() {
  const sandpay = await createSandPay({ port: 0 }, { dashboardDir: null });
  const sandpayUrl = await sandpay.listen();
  servers.push(() => sandpay.close());
  const shop = createPaytmShop({ SANDPAY_URL: sandpayUrl });
  const http = await new Promise((resolve) => {
    const s = shop.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(() => new Promise((resolve) => http.close(resolve)));
  const shopUrl = `http://127.0.0.1:${http.address().port}`;
  // Paytm webhooks are signed with the merchant key (CHECKSUMHASH), not a shared secret.
  sandpay.webhookTargets.push({ id: 'shop', url: `${shopUrl}/webhooks/paytm`, secret: 'unused', events: null, gateway: 'paytm' });
  return { sandpay, shop, shopUrl };
}

const unescape = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The action and hidden fields of the first form in a page. */
function parseForm(html) {
  const action = unescape(/<form[^>]*action="([^"]*)"/.exec(html)?.[1] ?? '');
  const fields = Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map(([, name, value]) => [unescape(name), unescape(value)]));
  return { action, fields };
}

const post = (url, fields) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields), redirect: 'manual' });

/** Checkout, post the token to showPaymentPage, pay, and post the result back to the shop. */
async function buy({ shopUrl }, outcome) {
  const toPaytm = parseForm(await (await fetch(`${shopUrl}/checkout`, { method: 'POST' })).text());
  const accepted = await post(toPaytm.action, toPaytm.fields);
  expect(accepted.status).toBe(303);
  const payPage = new URL(accepted.headers.get('location'), toPaytm.action);
  const back = parseForm(await (await post(payPage, { method: 'upi', outcome })).text());
  expect(back.action).toBe(`${shopUrl}/paytm/callback`);
  const page = await (await post(back.action, back.fields)).text();
  return { orderId: toPaytm.fields.orderId, back, page };
}

const status = async (shopUrl, id) => (await fetch(`${shopUrl}/api/orders/${id}`)).json();

describe('Paytm example shop', () => {
  it('verifies CHECKSUMHASH, confirms with the status API and marks the order paid', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'success');
    expect(page).toContain('Payment received');
    expect((await status(env.shopUrl, orderId)).status).toBe('paid');
  });

  it('reports a failed payment', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'insufficient_funds');
    expect(page).toContain('Payment failed');
    expect((await status(env.shopUrl, orderId)).status).toBe('failed');
  });

  it('leaves a pending payment open', async () => {
    const env = await start();
    const { orderId, page } = await buy(env, 'pending');
    expect(page).toContain('Payment pending');
    expect((await status(env.shopUrl, orderId)).status).toBe('created');
  });

  it('refuses a callback whose fields were changed after signing', async () => {
    const env = await start();
    const toPaytm = parseForm(await (await fetch(`${env.shopUrl}/checkout`, { method: 'POST' })).text());
    const accepted = await post(toPaytm.action, toPaytm.fields);
    const back = parseForm(await (await post(new URL(accepted.headers.get('location'), toPaytm.action), { method: 'upi', outcome: 'insufficient_funds' })).text());
    const response = await post(back.action, { ...back.fields, STATUS: 'TXN_SUCCESS' });
    expect(response.status).toBe(400);
    expect((await status(env.shopUrl, toPaytm.fields.orderId)).status).not.toBe('paid');
  });

  it('records the verified webhook for the order', async () => {
    const env = await start();
    const { orderId } = await buy(env, 'success');
    await env.sandpay.tick();
    await vi.waitFor(async () => expect((await status(env.shopUrl, orderId)).events).toEqual(['TXN_SUCCESS']), { timeout: 5000 });
  });

  it('rejects a webhook with a forged checksum', async () => {
    const env = await start();
    const response = await post(`${env.shopUrl}/webhooks/paytm`, { MID: 'SANDPAYTEST0000001', ORDERID: 'x', TXNAMOUNT: '499.00', STATUS: 'TXN_SUCCESS', TXNID: '1', CHECKSUMHASH: 'forged' });
    expect(response.status).toBe(401);
  });

  it('rate-limits the public callback routes', async () => {
    const env = await start();
    const forged = { MID: 'SANDPAYTEST0000001', ORDERID: 'x', TXNAMOUNT: '499.00', STATUS: 'TXN_SUCCESS', TXNID: '1', CHECKSUMHASH: 'forged' };
    const codes = [];
    for (let i = 0; i < 121; i++) codes.push((await post(`${env.shopUrl}/webhooks/paytm`, forged)).status);
    expect(codes.slice(0, 120).every((c) => c === 401)).toBe(true);
    expect(codes[120]).toBe(429);
  });
});
