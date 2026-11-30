// Generates docs/postman/sandpay.postman_collection.json: one folder per gateway with its
// core calls (signed in pre-request scripts where Postman's CryptoJS can), plus SandPay's
// control API. Credentials come from DEMO_CREDENTIALS, so the collection cannot drift.
//
// Usage: node --experimental-strip-types --no-warnings scripts/postman.ts
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DEMO_CREDENTIALS } from '../packages/gateway-kit/src/credentials.ts';

type Header = { key: string; value: string };
interface Item {
  name: string;
  request: { method: string; header: Header[]; url: string; body?: object; description?: string };
  event?: { listen: 'prerequest' | 'test'; script: { type: 'text/javascript'; exec: string[] } }[];
}
interface Folder {
  name: string;
  description: string;
  item: Item[];
}

const json = (value: unknown) => ({ mode: 'raw', raw: JSON.stringify(value, null, 2), options: { raw: { language: 'json' } } });
const form = (fields: Record<string, string>) => ({ mode: 'urlencoded', urlencoded: Object.entries(fields).map(([key, value]) => ({ key, value })) });
const req = (name: string, method: string, path: string, options: { headers?: Record<string, string>; body?: object; pre?: string[]; test?: string[]; description?: string } = {}): Item => ({
  name,
  request: { method, header: Object.entries(options.headers ?? {}).map(([key, value]) => ({ key, value })), url: `{{baseUrl}}${path}`, ...(options.body && { body: options.body }), ...(options.description && { description: options.description }) },
  ...((options.pre ?? options.test) && {
    event: [...(options.pre ? [{ listen: 'prerequest' as const, script: { type: 'text/javascript' as const, exec: options.pre } }] : []), ...(options.test ? [{ listen: 'test' as const, script: { type: 'text/javascript' as const, exec: options.test } }] : [])],
  }),
});
const saveToken = (variable: string, field = 'access_token') => [`pm.collectionVariables.set('${variable}', pm.response.json().${field});`];
const basic = (id: string, secret: string) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
const uniq = "pm.variables.set('ref', 'SP' + Date.now());";

export function buildCollection(): object {
  const c = DEMO_CREDENTIALS;
  const folders: Folder[] = [
    {
      name: 'Razorpay',
      description: 'Basic auth with the demo key. The SDK adds /v1 itself.',
      item: [
        req('Create order', 'POST', '/v1/orders', { headers: { Authorization: basic('rzp_test_SandPayDemo001', 'sandpay_demo_secret') }, body: json({ amount: 50000, currency: 'INR', receipt: '{{ref}}' }), pre: [uniq], test: ["pm.collectionVariables.set('razorpayOrderId', pm.response.json().id);"] }),
        req('Fetch order', 'GET', '/v1/orders/{{razorpayOrderId}}', { headers: { Authorization: basic('rzp_test_SandPayDemo001', 'sandpay_demo_secret') } }),
      ],
    },
    {
      name: 'PhonePe',
      description: 'O-Bearer token from /v1/oauth/token, then the PG v2 checkout APIs.',
      item: [
        req('Get token', 'POST', '/apis/pg-sandbox/v1/oauth/token', { body: form({ client_id: c.phonepe.id, client_secret: c.phonepe.secret, client_version: '1', grant_type: 'client_credentials' }), test: saveToken('phonepeToken') }),
        req('Create payment', 'POST', '/apis/pg-sandbox/checkout/v2/pay', { headers: { Authorization: 'O-Bearer {{phonepeToken}}' }, body: json({ merchantOrderId: '{{ref}}', amount: 10000, paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: 'http://localhost:3000/phonepe/return' } } }), pre: [uniq, "pm.collectionVariables.set('phonepeOrder', pm.variables.get('ref'));"] }),
        req('Order status', 'GET', '/apis/pg-sandbox/checkout/v2/order/{{phonepeOrder}}/status', { headers: { Authorization: 'O-Bearer {{phonepeToken}}' } }),
        req('Autopay setup', 'POST', '/apis/pg-sandbox/subscriptions/v2/setup', { headers: { Authorization: 'O-Bearer {{phonepeToken}}' }, body: json({ merchantOrderId: '{{ref}}', amount: 100, paymentFlow: { type: 'SUBSCRIPTION_SETUP', merchantSubscriptionId: 'MS{{ref}}', authWorkflowType: 'TRANSACTION', amountType: 'VARIABLE', maxAmount: 99900, frequency: 'ON_DEMAND' } }), pre: [uniq] }),
      ],
    },
    {
      name: 'Cashfree',
      description: 'x-client-id / x-client-secret headers; base URL {{baseUrl}}/pg.',
      item: [
        req('Create order', 'POST', '/pg/orders', { headers: { 'x-client-id': c.cashfree.id, 'x-client-secret': c.cashfree.secret, 'x-api-version': '2023-08-01' }, body: json({ order_id: '{{ref}}', order_amount: 499, order_currency: 'INR', customer_details: { customer_id: 'cust_1', customer_phone: '9876543210' } }), pre: [uniq, "pm.collectionVariables.set('cashfreeOrder', pm.variables.get('ref'));"] }),
        req('Get order', 'GET', '/pg/orders/{{cashfreeOrder}}', { headers: { 'x-client-id': c.cashfree.id, 'x-client-secret': c.cashfree.secret, 'x-api-version': '2023-08-01' } }),
        req('Create subscription', 'POST', '/pg/subscriptions', { headers: { 'x-client-id': c.cashfree.id, 'x-client-secret': c.cashfree.secret, 'x-api-version': '2025-01-01' }, body: json({ subscription_id: '{{ref}}', customer_details: { customer_phone: '9876543210' }, plan_details: { plan_name: 'Monthly', plan_type: 'ON_DEMAND', plan_max_amount: 999 } }), pre: [uniq] }),
        req('Create payment link', 'POST', '/pg/links', { headers: { 'x-client-id': c.cashfree.id, 'x-client-secret': c.cashfree.secret, 'x-api-version': '2023-08-01' }, body: json({ link_id: '{{ref}}', link_amount: 250, link_currency: 'INR', link_purpose: 'Workshop seat', customer_details: { customer_phone: '9876543210' } }), pre: [uniq] }),
      ],
    },
    {
      name: 'PayU',
      description: 'Hashes are sha512, computed in the pre-request scripts.',
      item: [
        req('Checkout form (_payment)', 'POST', '/_payment', {
          body: form({ key: c.payu.id, txnid: '{{ref}}', amount: '10.00', productinfo: 'Course', firstname: 'Asha', email: 'asha@example.com', phone: '9876543210', surl: 'http://localhost:3000/payu/success', furl: 'http://localhost:3000/payu/failure', hash: '{{payuHash}}' }),
          pre: [uniq, `const f = [pm.variables.get('payuKey') || '${c.payu.id}', pm.variables.get('ref'), '10.00', 'Course', 'Asha', 'asha@example.com', '', '', '', '', '', '', '', '', '', '', '${c.payu.secret}'];`, "pm.variables.set('payuHash', CryptoJS.SHA512(f.join('|')).toString());", "pm.collectionVariables.set('payuTxn', pm.variables.get('ref'));"],
        }),
        req('verify_payment', 'POST', '/merchant/postservice.php?form=2', {
          body: form({ key: c.payu.id, command: 'verify_payment', var1: '{{payuTxn}}', hash: '{{payuHash}}' }),
          pre: [`pm.variables.set('payuHash', CryptoJS.SHA512(['${c.payu.id}', 'verify_payment', pm.collectionVariables.get('payuTxn'), '${c.payu.secret}'].join('|')).toString());`],
        }),
      ],
    },
    {
      name: 'Paytm',
      description: 'Paytm signs bodies with its paytmchecksum library (AES + SHA-256), which Postman cannot run. Use the SDK or SandPay’s compat driver; this request shows the shape.',
      item: [req('Initiate transaction (sign with paytmchecksum)', 'POST', `/theia/api/v1/initiateTransaction?mid=${c.paytm.id}&orderId={{ref}}`, { body: json({ body: { requestType: 'Payment', mid: c.paytm.id, websiteName: 'WEBSTAGING', orderId: '{{ref}}', txnAmount: { value: '1.00', currency: 'INR' }, userInfo: { custId: 'CUST_1' } }, head: { signature: '<paytmchecksum>' } }), pre: [uniq] })],
    },
    {
      name: 'CCAvenue',
      description: 'encRequest is AES-128-CBC (key = md5(working key), IV 00..0f), hex encoded.',
      item: [
        req('Initiate transaction', 'POST', '/transaction/transaction.do?command=initiateTransaction', {
          body: form({ encRequest: '{{ccEnc}}', access_code: c.ccavenue.id }),
          pre: [
            uniq,
            `const plain = 'merchant_id=${c.ccavenue.extra.merchantId}&order_id=' + pm.variables.get('ref') + '&amount=10.00&currency=INR&redirect_url=http://localhost:3000/cc/return&cancel_url=http://localhost:3000/cc/cancel';`,
            `const enc = CryptoJS.AES.encrypt(plain, CryptoJS.MD5('${c.ccavenue.secret}'), { iv: CryptoJS.enc.Hex.parse('000102030405060708090a0b0c0d0e0f'), mode: CryptoJS.mode.CBC });`,
            "pm.variables.set('ccEnc', enc.ciphertext.toString(CryptoJS.enc.Hex));",
          ],
        }),
      ],
    },
    {
      name: 'Easebuzz',
      description: 'sha512(key|txnid|amount|productinfo|firstname|email|udf1…udf10|salt).',
      item: [
        req('Initiate link', 'POST', '/payment/initiateLink', {
          body: form({ key: c.easebuzz.id, txnid: '{{ref}}', amount: '499.00', productinfo: 'Course', firstname: 'Asha', email: 'asha@example.com', phone: '9876543210', surl: 'http://localhost:3000/ezb/s', furl: 'http://localhost:3000/ezb/f', hash: '{{ezbHash}}' }),
          pre: [uniq, `pm.variables.set('ezbHash', CryptoJS.SHA512(['${c.easebuzz.id}', pm.variables.get('ref'), '499.00', 'Course', 'Asha', 'asha@example.com', '', '', '', '', '', '', '', '', '', '', '${c.easebuzz.secret}'].join('|')).toString());`],
        }),
      ],
    },
    {
      name: 'Instamojo',
      description: 'OAuth client_credentials, then v2 payment requests.',
      item: [
        req('Get token', 'POST', '/oauth2/token/', { body: form({ grant_type: 'client_credentials', client_id: c.instamojo.id, client_secret: c.instamojo.secret }), test: saveToken('instamojoToken') }),
        req('Create payment request', 'POST', '/v2/payment_requests/', { headers: { Authorization: 'Bearer {{instamojoToken}}' }, body: form({ purpose: 'Workshop', amount: '99', buyer_name: 'Asha', email: 'asha@example.com', redirect_url: 'http://localhost:3000/mojo/return' }) }),
      ],
    },
    {
      name: 'Juspay',
      description: 'Basic auth with the API key and an x-merchantid header; served under /juspay.',
      item: [req('Create session', 'POST', '/juspay/session', { headers: { Authorization: basic(c.juspay.id, ''), 'x-merchantid': c.juspay.extra.merchantId }, body: json({ order_id: '{{ref}}', amount: '10.00', customer_id: 'cust_1', payment_page_client_id: c.juspay.extra.merchantId, return_url: 'http://localhost:3000/juspay/return' }), pre: [uniq] })],
    },
    {
      name: 'Pine Labs Plural',
      description: 'OAuth token, then checkout orders.',
      item: [
        req('Get token', 'POST', '/api/auth/v1/token', { body: json({ client_id: c.pinelabs.id, client_secret: c.pinelabs.secret, grant_type: 'client_credentials' }), test: saveToken('pluralToken') }),
        req('Create checkout order', 'POST', '/api/checkout/v1/orders', { headers: { Authorization: 'Bearer {{pluralToken}}' }, body: json({ merchant_order_reference: '{{ref}}', order_amount: { value: 50000, currency: 'INR' }, callback_url: 'http://localhost:3000/plural/callback' }), pre: [uniq], test: ["pm.collectionVariables.set('pluralOrderId', pm.response.json().order_id);"] }),
        req('Get order', 'GET', '/api/pay/v1/orders/{{pluralOrderId}}', { headers: { Authorization: 'Bearer {{pluralToken}}' } }),
      ],
    },
    {
      name: 'Zaakpay',
      description: 'HMAC-SHA256 checksum over sorted name=value& pairs (transact) or the data JSON (checkTxn).',
      item: [
        req('checkTxn', 'POST', '/checkTxn?v=5', {
          body: form({ data: '{{zpData}}', checksum: '{{zpChecksum}}' }),
          pre: [`const zpBody = JSON.stringify({ merchantIdentifier: '${c.zaakpay.id}', mode: '0', orderDetail: { orderId: pm.variables.get('zaakpayOrder') || 'ZP-1' } });`, "pm.variables.set('zpData', zpBody);", `pm.variables.set('zpChecksum', CryptoJS.HmacSHA256(zpBody, '${c.zaakpay.secret}').toString());`],
        }),
      ],
    },
    {
      name: 'BillDesk',
      description: 'Bodies are HS256 JWS with the client id in the header (content-type application/jose).',
      item: [
        req('Create order', 'POST', '/payments/ve1_2/orders/create', {
          headers: { 'content-type': 'application/jose', accept: 'application/jose', 'bd-traceid': '{{ref}}', 'bd-timestamp': '{{$timestamp}}' },
          body: { mode: 'raw', raw: '{{bdJws}}' },
          pre: [
            uniq,
            "const b64 = (s) => CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(s)).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_');",
            `const input = b64(JSON.stringify({ alg: 'HS256', clientid: '${c.billdesk.extra.clientId}' })) + '.' + b64(JSON.stringify({ mercid: '${c.billdesk.id}', orderid: pm.variables.get('ref'), amount: '300.00', currency: '356', ru: 'http://localhost:3000/billdesk/return', itemcode: 'DIRECT' }));`,
            `const sig = CryptoJS.enc.Base64.stringify(CryptoJS.HmacSHA256(input, '${c.billdesk.secret}')).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_');`,
            "pm.variables.set('bdJws', input + '.' + sig);",
          ],
        }),
      ],
    },
    {
      name: 'Airpay',
      description: 'privatekey = sha256(secret@username:|:password); checksum = sha256(sha256(username~:~password)@fields + IST date). Approximate API.',
      item: [
        req('verify.php', 'POST', '/order/verify.php', {
          body: form({ mercid: c.airpay.id, merchant_txnId: '{{airpayOrder}}', privatekey: '{{apKey}}', checksum: '{{apSum}}' }),
          pre: [
            `const u = '${c.airpay.extra.username}', p = '${c.airpay.extra.password}';`,
            `pm.variables.set('apKey', CryptoJS.SHA256('${c.airpay.secret}@' + u + ':|:' + p).toString());`,
            "const ist = new Date(Date.now() + 19800000).toISOString().slice(0, 10);",
            "const order = pm.collectionVariables.get('airpayOrder') || 'AP-1';",
            "pm.variables.set('airpayOrder', order);",
            `pm.variables.set('apSum', CryptoJS.SHA256(CryptoJS.SHA256(u + '~:~' + p).toString() + '@' + '${c.airpay.id}' + order + ist).toString());`,
          ],
        }),
      ],
    },
    {
      name: 'Stripe',
      description: 'Bearer sk_test_ key; form-encoded bodies. Also served on /v1 for stripe-node.',
      item: [
        req('Create PaymentIntent', 'POST', '/stripe/v1/payment_intents', { headers: { Authorization: `Bearer ${c.stripe.id}`, 'Idempotency-Key': '{{ref}}' }, body: form({ amount: '2000', currency: 'usd', 'payment_method_types[]': 'card', confirm: 'true', return_url: 'http://localhost:3000/stripe/return' }), pre: [uniq], test: ["pm.collectionVariables.set('stripeIntent', pm.response.json().id);"] }),
        req('Retrieve PaymentIntent', 'GET', '/stripe/v1/payment_intents/{{stripeIntent}}', { headers: { Authorization: `Bearer ${c.stripe.id}` } }),
        req('Create Checkout Session', 'POST', '/stripe/v1/checkout/sessions', { headers: { Authorization: `Bearer ${c.stripe.id}` }, body: form({ mode: 'payment', success_url: 'http://localhost:3000/ok?session_id={CHECKOUT_SESSION_ID}', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '1500', 'line_items[0][price_data][product_data][name]': 'Course', 'line_items[0][quantity]': '1' }) }),
      ],
    },
    {
      name: 'PayPal',
      description: 'OAuth (Basic client:secret), then Orders v2.',
      item: [
        req('Get token', 'POST', '/v1/oauth2/token', { headers: { Authorization: basic(c.paypal.id, c.paypal.secret) }, body: form({ grant_type: 'client_credentials' }), test: saveToken('paypalToken') }),
        req('Create order', 'POST', '/v2/checkout/orders', { headers: { Authorization: 'Bearer {{paypalToken}}', 'PayPal-Request-Id': '{{ref}}' }, body: json({ intent: 'CAPTURE', purchase_units: [{ reference_id: '{{ref}}', amount: { currency_code: 'USD', value: '25.00' } }], payment_source: { paypal: { experience_context: { return_url: 'http://localhost:3000/paypal/return', cancel_url: 'http://localhost:3000/paypal/cancel' } } } }), pre: [uniq], test: ["pm.collectionVariables.set('paypalOrder', pm.response.json().id);"] }),
        req('Capture order', 'POST', '/v2/checkout/orders/{{paypalOrder}}/capture', { headers: { Authorization: 'Bearer {{paypalToken}}' }, body: json({}) }),
      ],
    },
    {
      name: 'SandPay control API',
      description: 'Last, because it time-travels. Set sandpayToken to the session token printed by `sandpay start`.',
      item: [
        req('Health', 'GET', '/_sandpay/health'),
        req('Gateways and outage status', 'GET', '/_sandpay/api/gateways', { headers: { Authorization: 'Bearer {{sandpayToken}}' } }),
        req('Take Cashfree down', 'PUT', '/_sandpay/api/gateways/cashfree/outage', { headers: { Authorization: 'Bearer {{sandpayToken}}' }, body: json({ mode: 'down' }) }),
        req('Bring Cashfree back', 'PUT', '/_sandpay/api/gateways/cashfree/outage', { headers: { Authorization: 'Bearer {{sandpayToken}}' }, body: json({ mode: 'up' }) }),
        req('Time travel 1 day', 'POST', '/_sandpay/api/time/advance', { headers: { Authorization: 'Bearer {{sandpayToken}}' }, body: json({ duration: '1d' }) }),
        req('Settlement report (CSV)', 'GET', '/_sandpay/api/reports/settlements?format=csv', { headers: { Authorization: 'Bearer {{sandpayToken}}' } }),
      ],
    },
  ];
  return {
    info: { name: 'SandPay — every gateway', description: 'Requests for every gateway SandPay emulates, against a local server. All credentials are SandPay demo values; SandPay refuses live keys.', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [
      { key: 'baseUrl', value: 'http://localhost:4010' },
      { key: 'sandpayToken', value: '' },
    ],
    item: folders,
  };
}

export const COLLECTION_PATH = new URL('../docs/postman/sandpay.postman_collection.json', import.meta.url);
export const render = (): string => `${JSON.stringify(buildCollection(), null, 2)}\n`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(COLLECTION_PATH, render());
