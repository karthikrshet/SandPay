// The PayU shop against a real SandPay, without a browser: the tests submit each
// auto-posting form the way the browser's script would.
import { createSandPay } from '@sandpay/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPayuShop } from './payu.js';

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((close) => close()));
});

async function start() {
  const sandpay = await createSandPay({ port: 0 }, { dashboardDir: null });
  const sandpayUrl = await sandpay.listen();
  servers.push(() => sandpay.close());
  const shop = createPayuShop({ SANDPAY_URL: sandpayUrl });
  const http = await new Promise((resolve) => {
    const s = shop.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(() => new Promise((resolve) => http.close(resolve)));
  const shopUrl = `http://127.0.0.1:${http.address().port}`;
  // PayU webhooks are integrity-checked by the reverse hash, not a shared secret.
  sandpay.webhookTargets.push({ id: 'shop', url: `${shopUrl}/webhooks/payu`, secret: 'unused', events: null, gateway: 'payu' });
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

/** Checkout, post the signed form to PayU, pay, and post the result back to the shop. */
async function buy({ shopUrl }, outcome) {
  const toPayu = parseForm(await (await fetch(`${shopUrl}/checkout`, { method: 'POST' })).text());
  const accepted = await post(toPayu.action, toPayu.fields);
  expect(accepted.status).toBe(303);
  const payPage = new URL(accepted.headers.get('location'), toPayu.action);
  const back = parseForm(await (await post(payPage, { method: 'upi', outcome })).text());
  expect(back.action).toBe(`${shopUrl}/payu/return`);
  const page = await (await post(back.action, back.fields)).text();
  return { txnid: toPayu.fields.txnid, back, page };
}

const status = async (shopUrl, id) => (await fetch(`${shopUrl}/api/orders/${id}`)).json();

describe('PayU example shop', () => {
  it('verifies the reverse hash, confirms with verify_payment and marks the order paid', async () => {
    const env = await start();
    const { txnid, page } = await buy(env, 'success');
    expect(page).toContain('Payment received');
    expect((await status(env.shopUrl, txnid)).status).toBe('paid');
  });

  it('reports a failed payment', async () => {
    const env = await start();
    const { txnid, page } = await buy(env, 'insufficient_funds');
    expect(page).toContain('Payment failed');
    expect((await status(env.shopUrl, txnid)).status).toBe('failed');
  });

  it('refuses a return whose fields were changed after signing', async () => {
    const env = await start();
    const toPayu = parseForm(await (await fetch(`${env.shopUrl}/checkout`, { method: 'POST' })).text());
    const accepted = await post(toPayu.action, toPayu.fields);
    const back = parseForm(await (await post(new URL(accepted.headers.get('location'), toPayu.action), { method: 'upi', outcome: 'insufficient_funds' })).text());
    const response = await post(back.action, { ...back.fields, status: 'success' });
    expect(response.status).toBe(400);
    expect((await status(env.shopUrl, toPayu.fields.txnid)).status).not.toBe('paid');
  });

  it('records the verified webhook for the order', async () => {
    const env = await start();
    const { txnid } = await buy(env, 'success');
    await env.sandpay.tick();
    await vi.waitFor(async () => expect((await status(env.shopUrl, txnid)).events).toEqual(['success']), { timeout: 5000 });
  });

  it('rejects a webhook with a forged hash', async () => {
    const env = await start();
    const response = await post(`${env.shopUrl}/webhooks/payu`, { key: 'sp_test_key', txnid: 'x', amount: '499.00', status: 'success', hash: '0'.repeat(128) });
    expect(response.status).toBe(401);
  });

  it('rate-limits the public callback routes', async () => {
    const env = await start();
    const forged = { key: 'sp_test_key', txnid: 'x', amount: '499.00', status: 'success', hash: '0'.repeat(128) };
    const codes = [];
    for (let i = 0; i < 121; i++) codes.push((await post(`${env.shopUrl}/webhooks/payu`, forged)).status);
    expect(codes.slice(0, 120).every((c) => c === 401)).toBe(true);
    expect(codes[120]).toBe(429);
  });
});
