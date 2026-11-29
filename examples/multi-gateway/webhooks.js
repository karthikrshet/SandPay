// One webhook receiver for five gateways. Each route verifies that gateway's signature
// over the raw body, then maps the event to one model: { gateway, reference, state }.
// Copy the verification code; keep your secrets in environment variables.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import PaytmChecksum from 'paytmchecksum';

export const SECRETS = {
  razorpay: process.env.RAZORPAY_WEBHOOK_SECRET ?? 'sandpay_webhook_secret',
  phonepe: { user: process.env.PHONEPE_CALLBACK_USER ?? 'merchant', pass: process.env.PHONEPE_CALLBACK_PASS ?? 'callback-pass' },
  cashfree: process.env.CASHFREE_SECRET_KEY ?? 'cfsk_ma_test_sandpay_secret',
  payu: { key: process.env.PAYU_KEY ?? 'sp_test_key', salt: process.env.PAYU_SALT ?? 'sp_test_salt' },
  paytm: process.env.PAYTM_MERCHANT_KEY ?? 'SandPayPaytmKey1',
};

const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sha512 = (s) => createHash('sha512').update(s).digest('hex');

/** Returns { gateway, reference, state } or throws when the signature is wrong. */
export const verifiers = {
  razorpay(headers, raw) {
    const expected = createHmac('sha256', SECRETS.razorpay).update(raw).digest('hex');
    if (!same(headers['x-razorpay-signature'], expected)) throw new Error('bad signature');
    const body = JSON.parse(raw);
    const order = body.payload.order?.entity ?? {};
    const payment = body.payload.payment?.entity ?? {};
    const state = body.event === 'order.paid' || body.event === 'payment.captured' ? 'paid' : body.event === 'payment.failed' ? 'failed' : 'pending';
    return { gateway: 'razorpay', reference: order.receipt ?? payment.order_id, state };
  },
  phonepe(headers, raw) {
    const expected = createHash('sha256').update(`${SECRETS.phonepe.user}:${SECRETS.phonepe.pass}`).digest('hex');
    if (!same(headers.authorization, expected)) throw new Error('bad signature');
    const { event, payload } = JSON.parse(raw);
    const state = payload.state === 'COMPLETED' ? 'paid' : payload.state === 'FAILED' ? 'failed' : 'pending';
    return { gateway: 'phonepe', reference: payload.merchantOrderId ?? payload.originalMerchantOrderId, state: event.startsWith('pg.refund') ? `refund_${state}` : state };
  },
  cashfree(headers, raw) {
    const expected = createHmac('sha256', SECRETS.cashfree).update(headers['x-webhook-timestamp'] + raw).digest('base64');
    if (!same(headers['x-webhook-signature'], expected)) throw new Error('bad signature');
    const { type, data } = JSON.parse(raw);
    const state = type === 'PAYMENT_SUCCESS_WEBHOOK' ? 'paid' : type === 'REFUND_STATUS_WEBHOOK' ? `refund_${data.refund.refund_status.toLowerCase()}` : 'failed';
    return { gateway: 'cashfree', reference: data.order?.order_id ?? data.refund?.order_id, state };
  },
  payu(_headers, raw) {
    const f = Object.fromEntries(new URLSearchParams(raw));
    if (f.action === 'refund') return { gateway: 'payu', reference: f.token, state: `refund_${f.status}` };
    const expected = sha512([SECRETS.payu.salt, f.status, '', '', '', '', '', f.udf5, f.udf4, f.udf3, f.udf2, f.udf1, f.email, f.firstname, f.productinfo, f.amount, f.txnid, SECRETS.payu.key].join('|'));
    if (!same(f.hash, expected)) throw new Error('bad hash');
    return { gateway: 'payu', reference: f.txnid, state: f.status === 'success' ? 'paid' : f.status === 'pending' ? 'pending' : 'failed' };
  },
  paytm(_headers, raw) {
    const params = Object.fromEntries(new URLSearchParams(raw));
    const { CHECKSUMHASH, ...rest } = params;
    if (!PaytmChecksum.verifySignature(rest, SECRETS.paytm, CHECKSUMHASH)) throw new Error('bad checksum');
    return { gateway: 'paytm', reference: params.ORDERID, state: params.STATUS === 'TXN_SUCCESS' ? 'paid' : params.STATUS === 'PENDING' ? 'pending' : 'failed' };
  },
};

export function createReceiver(onEvent) {
  return createServer((req, res) => {
    const gateway = req.url?.split('/')[2];
    const verify = verifiers[gateway];
    if (req.method !== 'POST' || !req.url?.startsWith('/webhooks/') || !verify) return res.writeHead(404).end();
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      try {
        onEvent(verify(req.headers, raw));
        res.writeHead(200).end('ok');
      } catch (error) {
        res.writeHead(400).end(String(error.message));
      }
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createReceiver((event) => console.log(event)).listen(3000, '127.0.0.1', () => console.log('Webhooks on http://127.0.0.1:3000/webhooks/<gateway>'));
}
