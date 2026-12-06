// An Express shop that takes test payments through Cashfree Payment Gateway (API 2023-08-01).
// The patterns that matter:
//   1. create the order on the server; Cashfree takes rupees, so send 499 and never a float
//      sum you computed in the browser;
//   2. after the return to order_meta.return_url, fetch the order and its payments: the
//      return URL carries only the order id, and an ACTIVE order may hold a failed attempt;
//   3. verify the webhook: base64 HMAC-SHA256 of timestamp + raw body with the secret key,
//      compared in constant time, then de-duplicate.
//
// With SANDPAY_URL set, everything talks to SandPay; unset, to Cashfree's sandbox.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';

export function createCashfreeShop(env = process.env) {
  const clientId = env.CASHFREE_CLIENT_ID ?? 'TEST_SANDPAY_APP_ID';
  const clientSecret = env.CASHFREE_CLIENT_SECRET ?? 'cfsk_ma_test_sandpay_secret';
  const sandpayUrl = env.SANDPAY_URL;
  const api = sandpayUrl ? `${sandpayUrl}/pg` : 'https://sandbox.cashfree.com/pg';
  const headers = { 'content-type': 'application/json', 'x-client-id': clientId, 'x-client-secret': clientSecret, 'x-api-version': '2023-08-01' };

  /** order_id → { status: 'created' | 'paid' | 'failed', events: string[] } */
  const orders = new Map();
  const seenEvents = new Set();

  const safeEqual = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  async function cashfree(path, init = {}) {
    const response = await fetch(`${api}${path}`, { ...init, headers });
    const body = await response.json();
    if (!response.ok) throw new Error(`Cashfree ${path} failed: ${body.message ?? response.status}`);
    return body;
  }

  /** PAID is final. Otherwise the newest attempt decides: FAILED or USER_DROPPED fails it. */
  async function refresh(orderId) {
    const order = orders.get(orderId);
    if (!order || order.status === 'paid') return order;
    const id = encodeURIComponent(orderId);
    const { order_status: state } = await cashfree(`/orders/${id}`);
    if (state === 'PAID') order.status = 'paid';
    else {
      const attempts = await cashfree(`/orders/${id}/payments`);
      const latest = attempts.sort((a, b) => String(b.payment_time ?? '').localeCompare(String(a.payment_time ?? '')))[0];
      if (state === 'EXPIRED' || state === 'TERMINATED' || ['FAILED', 'USER_DROPPED', 'CANCELLED'].includes(latest?.payment_status)) order.status = 'failed';
    }
    return order;
  }

  const app = express();

  app.get('/', (_req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cashfree demo shop</title></head>
<body>
<h1>Demo shop</h1>
<p>Test T-shirt — ₹499.00</p>
<form method="post" action="/checkout"><button>Pay with Cashfree</button></form>
</body>
</html>`);
  });

  app.post('/checkout', async (req, res, next) => {
    try {
      const orderId = `shop-${Date.now()}-${orders.size + 1}`;
      const created = await cashfree('/orders', {
        method: 'POST',
        body: JSON.stringify({
          order_id: orderId,
          order_amount: 499,
          order_currency: 'INR',
          customer_details: { customer_id: 'demo_customer', customer_phone: '9999999999' },
          order_meta: { return_url: `${req.protocol}://${req.get('host')}/return?order_id={order_id}` },
        }),
      });
      orders.set(orderId, { status: 'created', events: [] });
      // SandPay serves the payment page for a session directly. On Cashfree the browser
      // opens it with the JS SDK, so send that page instead.
      if (sandpayUrl) return res.redirect(303, `${sandpayUrl}/_sandpay/pay/cashfree/${encodeURIComponent(created.payment_session_id)}`);
      res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Redirecting to Cashfree</title>
<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script></head>
<body><script>Cashfree({ mode: 'sandbox' }).checkout({ paymentSessionId: ${JSON.stringify(created.payment_session_id)}, redirectTarget: '_self' });</script></body></html>`);
    } catch (error) {
      next(error);
    }
  });

  app.get('/return', async (req, res, next) => {
    try {
      const orderId = String(req.query.order_id ?? '');
      if (!orders.has(orderId)) return res.status(404).send('Unknown order');
      const order = await refresh(orderId);
      const message = order.status === 'paid' ? 'Payment received. Thank you!' : order.status === 'failed' ? 'Payment failed. You have not been charged.' : 'Payment pending. We will update you shortly.';
      res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Order ${orderId}</title></head><body><p role="status">${message}</p></body></html>`);
    } catch (error) {
      next(error);
    }
  });

  // Raw body: the signature covers the exact bytes.
  app.post('/webhooks/cashfree', express.text({ type: 'application/json' }), (req, res) => {
    const timestamp = req.get('x-webhook-timestamp') ?? '';
    const expected = createHmac('sha256', clientSecret).update(timestamp + req.body).digest('base64');
    if (!safeEqual(req.get('x-webhook-signature'), expected)) return res.status(401).send('bad signature');

    const { type, data } = JSON.parse(req.body);
    const key = `${type}:${data.payment?.cf_payment_id ?? data.refund?.cf_refund_id}`;
    if (seenEvents.has(key)) return res.status(200).send('duplicate ignored');
    seenEvents.add(key);

    const order = orders.get(data.order?.order_id);
    if (order) {
      order.events.push(type);
      if (type === 'PAYMENT_SUCCESS_WEBHOOK') order.status = 'paid';
      else if ((type === 'PAYMENT_FAILED_WEBHOOK' || type === 'PAYMENT_USER_DROPPED_WEBHOOK') && order.status !== 'paid') order.status = 'failed';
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
  createCashfreeShop().app.listen(port, '127.0.0.1', () => {
    console.log(`Cashfree demo shop on http://127.0.0.1:${port} (payments via ${process.env.SANDPAY_URL ?? 'Cashfree sandbox'})`);
  });
}
