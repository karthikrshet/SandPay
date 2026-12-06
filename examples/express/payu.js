// An Express shop that takes test payments through PayU's hosted checkout (_payment).
// The patterns that matter:
//   1. the server sets the amount and signs the request: sha512(key|txnid|amount|productinfo|
//      firstname|email|udf1..udf5||||||SALT); the browser only auto-posts the signed form;
//   2. the customer comes back as a POST to surl or furl with a reverse hash. Check that
//      hash, and keep the exact amount string you sent ("499.00") to compare against;
//   3. confirm with the verify_payment API before shipping anything;
//   4. webhooks carry the same fields and reverse hash, so they are verified the same way;
//   5. rate-limit the public callback routes: anyone can POST to them, and each request
//      costs a SHA-512 and a call to PayU.
//
// With SANDPAY_URL set, everything talks to SandPay; unset, to PayU's test environment.
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';
import rateLimit from 'express-rate-limit';

const AMOUNT = '499.00';

export function createPayuShop(env = process.env) {
  const key = env.PAYU_KEY ?? 'sp_test_key';
  const salt = env.PAYU_SALT ?? 'sp_test_salt';
  const base = env.SANDPAY_URL ?? 'https://test.payu.in';
  const infoBase = env.SANDPAY_URL ?? 'https://test.info.payu.in';

  /** txnid → { status: 'created' | 'paid' | 'failed', events: string[] } */
  const orders = new Map();
  const seenEvents = new Set();

  const sha512 = (text) => createHash('sha512').update(text).digest('hex');
  const safeEqual = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a.toLowerCase()), Buffer.from(b));
  const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const udfs = (f) => [f.udf1 ?? '', f.udf2 ?? '', f.udf3 ?? '', f.udf4 ?? '', f.udf5 ?? ''];

  const requestHash = (f) => sha512([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, ...udfs(f), '', '', '', '', '', salt].join('|'));
  const responseHash = (f) => sha512([salt, f.status, '', '', '', '', '', ...udfs(f).reverse(), f.email, f.firstname, f.productinfo, f.amount, f.txnid, f.key].join('|'));

  /** A result is ours only if the reverse hash matches and it is for the amount we asked. */
  function verifyResponse(fields) {
    return fields.key === key && fields.amount === AMOUNT && safeEqual(fields.hash, responseHash(fields));
  }

  async function verifyPayment(txnid) {
    const command = 'verify_payment';
    const response = await fetch(`${infoBase}/merchant/postservice.php?form=2`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ key, command, var1: txnid, hash: sha512([key, command, txnid, salt].join('|')) }),
    });
    if (!response.ok) throw new Error(`PayU verify_payment failed: HTTP ${response.status}`);
    return (await response.json()).transaction_details?.[txnid];
  }

  function record(txnid, status) {
    const order = orders.get(txnid);
    if (!order || order.status === 'paid') return order;
    if (status === 'success') order.status = 'paid';
    else if (status === 'failure') order.status = 'failed';
    return order;
  }

  const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body>${body}</body></html>`;

  // Generous enough for webhook bursts, which arrive from a few gateway IPs.
  const callbackLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });

  const app = express();

  app.get('/', (_req, res) => {
    res.type('html').send(page('PayU demo shop', `<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with PayU</button></form>`));
  });

  // Builds the signed form and posts it to PayU from the browser.
  app.post('/checkout', (req, res) => {
    const txnid = `shop${Date.now()}${orders.size + 1}`;
    const shop = `${req.protocol}://${req.get('host')}`;
    const fields = { key, txnid, amount: AMOUNT, productinfo: 'Test T-shirt', firstname: 'Asha', email: 'asha@example.com', phone: '9999999999', surl: `${shop}/payu/return`, furl: `${shop}/payu/return` };
    orders.set(txnid, { status: 'created', events: [] });
    const inputs = Object.entries({ ...fields, hash: requestHash(fields) })
      .map(([name, value]) => `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`)
      .join('');
    res.type('html').send(page('Redirecting to PayU', `<form id="payu" method="post" action="${escape(`${base}/_payment`)}">${inputs}<button>Continue to PayU</button></form><script>document.getElementById('payu').submit()</script>`));
  });

  // surl and furl: the browser posts the result here. Trust the hash, then ask PayU.
  app.post('/payu/return', callbackLimit, express.urlencoded({ extended: false }), async (req, res, next) => {
    try {
      const fields = req.body ?? {};
      if (!orders.has(fields.txnid) || !verifyResponse(fields)) return res.status(400).type('html').send(page('Payment', '<p role="status">We could not verify this payment.</p>'));
      const confirmed = await verifyPayment(fields.txnid);
      const order = record(fields.txnid, confirmed?.status);
      const message = order.status === 'paid' ? 'Payment received. Thank you!' : order.status === 'failed' ? 'Payment failed. You have not been charged.' : 'Payment pending. We will update you shortly.';
      res.type('html').send(page(`Order ${fields.txnid}`, `<p role="status">${message}</p>`));
    } catch (error) {
      next(error);
    }
  });

  app.post('/webhooks/payu', callbackLimit, express.urlencoded({ extended: false }), (req, res) => {
    const fields = req.body ?? {};
    if (!verifyResponse(fields)) return res.status(401).send('bad hash');
    const eventKey = `${fields.mihpayid}:${fields.status}`;
    if (seenEvents.has(eventKey)) return res.status(200).send('duplicate ignored');
    seenEvents.add(eventKey);
    const order = orders.get(fields.txnid);
    if (order) {
      order.events.push(fields.status);
      record(fields.txnid, fields.status);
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
  createPayuShop().app.listen(port, '127.0.0.1', () => {
    console.log(`PayU demo shop on http://127.0.0.1:${port} (payments via ${process.env.SANDPAY_URL ?? 'PayU test'})`);
  });
}
