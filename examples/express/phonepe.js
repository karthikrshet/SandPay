// An Express shop that takes test payments through PhonePe's Standard Checkout (v2).
// The patterns that matter:
//   1. create the order on the server, never trust an amount from the browser;
//   2. after the redirect, ask PhonePe for the order status: the redirect itself is a
//      plain GET with no result in it, so it proves nothing;
//   3. verify the webhook's Authorization header (SHA-256 of username:password), then
//      de-duplicate and treat COMPLETED as paid;
//   4. cache the O-Bearer token until it expires instead of fetching one per request.
//
// With SANDPAY_URL set, everything talks to SandPay; unset, to PhonePe's UAT sandbox.
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';

export function createPhonePeShop(env = process.env) {
  const clientId = env.PHONEPE_CLIENT_ID ?? 'SANDPAYTEST_CLIENT';
  const clientSecret = env.PHONEPE_CLIENT_SECRET ?? 'sandpay_phonepe_secret';
  const clientVersion = env.PHONEPE_CLIENT_VERSION ?? '1';
  const callbackUser = env.PHONEPE_CALLBACK_USER ?? 'merchant';
  const callbackPass = env.PHONEPE_CALLBACK_PASS ?? 'callback-pass';
  const api = env.SANDPAY_URL ? `${env.SANDPAY_URL}/apis/pg-sandbox` : 'https://api-preprod.phonepe.com/apis/pg-sandbox';

  /** merchantOrderId → { status: 'created' | 'paid' | 'failed', events: string[] } */
  const orders = new Map();
  const seenEvents = new Set();
  let token = null;

  const safeEqual = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  async function phonepe(path, init = {}) {
    if (!token || token.expiresAt - 60 <= Date.now() / 1000) {
      const response = await fetch(`${api}/v1/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, client_version: clientVersion, grant_type: 'client_credentials' }),
      });
      if (!response.ok) throw new Error(`PhonePe token request failed: HTTP ${response.status}`);
      const body = await response.json();
      token = { value: body.access_token, expiresAt: body.expires_at };
    }
    const response = await fetch(`${api}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `O-Bearer ${token.value}`, ...init.headers },
    });
    const body = await response.json();
    if (!response.ok) throw new Error(`PhonePe ${path} failed: ${body.message ?? response.status}`);
    return body;
  }

  /** Map PhonePe's order state onto the shop's. PENDING stays as it is until resolved. */
  function record(merchantOrderId, state) {
    const order = orders.get(merchantOrderId);
    if (!order || order.status === 'paid') return order;
    if (state === 'COMPLETED') order.status = 'paid';
    else if (state === 'FAILED') order.status = 'failed';
    return order;
  }

  const app = express();

  app.get('/', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PhonePe demo shop</title></head>
<body>
<h1>Demo shop</h1>
<p>Test T-shirt — ₹499.00</p>
<form method="post" action="/checkout"><button>Pay with PhonePe</button></form>
</body>
</html>`);
  });

  // A form post, so the browser follows the redirect to the payment page.
  app.post('/checkout', async (req, res, next) => {
    try {
      const merchantOrderId = `shop-${Date.now()}-${orders.size + 1}`;
      const returnUrl = `${req.protocol}://${req.get('host')}/return?order=${encodeURIComponent(merchantOrderId)}`;
      const payment = await phonepe('/checkout/v2/pay', {
        method: 'POST',
        body: JSON.stringify({ merchantOrderId, amount: 49900, paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: returnUrl } } }),
      });
      orders.set(merchantOrderId, { status: 'created', events: [] });
      res.redirect(303, payment.redirectUrl);
    } catch (error) {
      next(error);
    }
  });

  // The customer comes back here. The status call, not the redirect, decides the result.
  app.get('/return', async (req, res, next) => {
    try {
      const merchantOrderId = String(req.query.order ?? '');
      if (!orders.has(merchantOrderId)) return res.status(404).send('Unknown order');
      const status = await phonepe(`/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status`);
      const order = record(merchantOrderId, status.state);
      const message = order.status === 'paid' ? 'Payment received. Thank you!' : order.status === 'failed' ? 'Payment failed. You have not been charged.' : 'Payment pending. We will update you shortly.';
      res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Order ${merchantOrderId}</title></head><body><p role="status">${message}</p></body></html>`);
    } catch (error) {
      next(error);
    }
  });

  app.post('/webhooks/phonepe', express.text({ type: 'application/json' }), (req, res) => {
    const expected = createHash('sha256').update(`${callbackUser}:${callbackPass}`).digest('hex');
    if (!safeEqual(req.get('authorization'), expected)) return res.status(401).send('bad authorization');

    const { event, payload } = JSON.parse(req.body);
    const key = `${event}:${payload.orderId ?? payload.merchantOrderId}:${payload.state}`;
    if (seenEvents.has(key)) return res.status(200).send('duplicate ignored');
    seenEvents.add(key);

    if (event.startsWith('checkout.order.')) {
      const order = orders.get(payload.merchantOrderId);
      if (order) {
        order.events.push(event);
        record(payload.merchantOrderId, payload.state);
      }
    }
    res.status(200).send('ok');
  });

  app.get('/api/orders/:id', (req, res) => {
    const order = orders.get(req.params.id);
    if (!order) return res.status(404).json({ error: 'unknown order' });
    res.json(order);
  });

  return { app, orders };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  createPhonePeShop().app.listen(port, '127.0.0.1', () => {
    console.log(`PhonePe demo shop on http://127.0.0.1:${port} (payments via ${process.env.SANDPAY_URL ?? 'PhonePe UAT'})`);
  });
}
