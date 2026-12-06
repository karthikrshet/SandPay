// An Express shop that takes test payments through Paytm's payment page (Initiate
// Transaction + showPaymentPage). The patterns that matter:
//   1. the server sets the amount and signs initiateTransaction with the merchant key;
//   2. the customer comes back as a POST to callbackUrl. Verify CHECKSUMHASH with the
//      official paytmchecksum library, then check the amount is the one you asked for;
//   3. confirm with the signed order status API before shipping: TXN_SUCCESS is paid,
//      PENDING stays open, TXN_FAILURE failed;
//   4. webhooks carry the same signed fields and are verified the same way;
//   5. rate-limit the public callback routes: anyone can POST to them, and each request
//      costs a checksum check and a call to Paytm.
//
// With SANDPAY_URL set, everything talks to SandPay; unset, to Paytm's staging gateway.
import { pathToFileURL } from 'node:url';
import express from 'express';
import rateLimit from 'express-rate-limit';
import PaytmChecksum from 'paytmchecksum';

const AMOUNT = '499.00';

export function createPaytmShop(env = process.env) {
  const mid = env.PAYTM_MID ?? 'SANDPAYTEST0000001';
  const merchantKey = env.PAYTM_MERCHANT_KEY ?? 'SandPayPaytmKey1';
  const website = env.PAYTM_WEBSITE ?? 'WEBSTAGING';
  const base = env.SANDPAY_URL ?? 'https://securegw-stage.paytm.in';

  /** orderId → { status: 'created' | 'paid' | 'failed', events: string[] } */
  const orders = new Map();
  const seenEvents = new Set();

  const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body>${body}</body></html>`;

  async function signed(path, body) {
    const signature = await PaytmChecksum.generateSignature(JSON.stringify(body), merchantKey);
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body, head: { signature } }) });
    if (!response.ok) throw new Error(`Paytm ${path} failed: HTTP ${response.status}`);
    return (await response.json()).body;
  }

  /** Verifies CHECKSUMHASH over the posted params and that they are for this order's amount. */
  function verifyParams(params) {
    const { CHECKSUMHASH: checksum, ...rest } = params;
    return typeof checksum === 'string' && rest.MID === mid && rest.TXNAMOUNT === AMOUNT && PaytmChecksum.verifySignature(rest, merchantKey, checksum);
  }

  function record(orderId, status) {
    const order = orders.get(orderId);
    if (!order || order.status === 'paid') return order;
    if (status === 'TXN_SUCCESS') order.status = 'paid';
    else if (status === 'TXN_FAILURE') order.status = 'failed';
    return order;
  }

  // Generous enough for webhook bursts, which arrive from a few gateway IPs.
  const callbackLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });

  const app = express();

  app.get('/', (_req, res) => {
    res.type('html').send(page('Paytm demo shop', `<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with Paytm</button></form>`));
  });

  app.post('/checkout', async (req, res, next) => {
    try {
      const orderId = `shop${Date.now()}${orders.size + 1}`;
      const callbackUrl = `${req.protocol}://${req.get('host')}/paytm/callback`;
      const result = await signed(`/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(mid)}&orderId=${encodeURIComponent(orderId)}`, {
        requestType: 'Payment',
        mid,
        websiteName: website,
        orderId,
        callbackUrl,
        txnAmount: { value: AMOUNT, currency: 'INR' },
        userInfo: { custId: 'demo_customer' },
      });
      if (!result.txnToken) throw new Error(`initiateTransaction failed: ${result.resultInfo?.resultMsg}`);
      orders.set(orderId, { status: 'created', events: [] });
      const action = `${base}/theia/api/v1/showPaymentPage?mid=${encodeURIComponent(mid)}&orderId=${encodeURIComponent(orderId)}`;
      const inputs = Object.entries({ mid, orderId, txnToken: result.txnToken }).map(([name, value]) => `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`).join('');
      res.type('html').send(page('Redirecting to Paytm', `<form id="paytm" method="post" action="${escape(action)}">${inputs}<button>Continue to Paytm</button></form><script>document.getElementById('paytm').submit()</script>`));
    } catch (error) {
      next(error);
    }
  });

  // callbackUrl: verify the checksum, then ask Paytm for the status before deciding.
  app.post('/paytm/callback', callbackLimit, express.urlencoded({ extended: false }), async (req, res, next) => {
    try {
      const params = req.body ?? {};
      if (!orders.has(params.ORDERID) || !verifyParams(params)) return res.status(400).type('html').send(page('Payment', '<p role="status">We could not verify this payment.</p>'));
      const status = await signed('/v3/order/status', { mid, orderId: params.ORDERID });
      const order = record(params.ORDERID, status.resultInfo?.resultStatus);
      const message = order.status === 'paid' ? 'Payment received. Thank you!' : order.status === 'failed' ? 'Payment failed. You have not been charged.' : 'Payment pending. We will update you shortly.';
      res.type('html').send(page(`Order ${params.ORDERID}`, `<p role="status">${message}</p>`));
    } catch (error) {
      next(error);
    }
  });

  app.post('/webhooks/paytm', callbackLimit, express.urlencoded({ extended: false }), (req, res) => {
    const params = req.body ?? {};
    if (!verifyParams(params)) return res.status(401).send('bad checksum');
    const eventKey = `${params.TXNID}:${params.STATUS}`;
    if (seenEvents.has(eventKey)) return res.status(200).send('duplicate ignored');
    seenEvents.add(eventKey);
    const order = orders.get(params.ORDERID);
    if (order) {
      order.events.push(params.STATUS);
      record(params.ORDERID, params.STATUS);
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
  createPaytmShop().app.listen(port, '127.0.0.1', () => {
    console.log(`Paytm demo shop on http://127.0.0.1:${port} (payments via ${process.env.SANDPAY_URL ?? 'Paytm staging'})`);
  });
}
