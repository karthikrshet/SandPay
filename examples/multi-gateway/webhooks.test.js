// Runs SandPay with all five gateways, pays one order on each through its own API and
// checks the receiver verifies every webhook and maps it to the same model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll as after, beforeAll as before, test } from 'vitest';
import PaytmChecksum from 'paytmchecksum';
import { createSandPay } from '@sandpay/server';
import { createReceiver } from './webhooks.js';

const events = [];
let sandpay;
let receiver;
let base;

before(async () => {
  receiver = createReceiver((e) => events.push(e));
  await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
  const hook = (g, secret) => ({ url: `http://127.0.0.1:${receiver.address().port}/webhooks/${g}`, secret, gateway: g });
  sandpay = await createSandPay({ port: 0, webhooks: [hook('razorpay', 'sandpay_webhook_secret'), hook('phonepe', 'merchant:callback-pass'), hook('cashfree', 'cfsk_ma_test_sandpay_secret'), hook('payu', 'x'), hook('paytm', 'x')] }, { dashboardDir: null });
  base = await sandpay.listen();
});

after(async () => {
  await sandpay.close();
  receiver.close();
});

const form = (fields) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields), redirect: 'manual' });
const json = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const payPage = (path) => fetch(`${base}${path}`, form({ method: 'upi', outcome: 'success' }));

test('every gateway webhook verifies and maps to "paid"', async () => {
  // Razorpay
  const auth = { authorization: `Basic ${Buffer.from('rzp_test_SandPayDemo001:sandpay_demo_secret').toString('base64')}` };
  const order = await (await fetch(`${base}/v1/orders`, json({ amount: 50000, currency: 'INR', receipt: 'rzp-1' }, auth))).json();
  await fetch(`${base}/_sandpay/checkout/pay`, json({ key_id: 'rzp_test_SandPayDemo001', order_id: order.id, method: 'upi', scenario: 'success' }, { origin: 'http://localhost' }));

  // PhonePe
  const token = (await (await fetch(`${base}/apis/pg-sandbox/v1/oauth/token`, form({ client_id: 'SANDPAYTEST_CLIENT', client_secret: 'sandpay_phonepe_secret', client_version: '1', grant_type: 'client_credentials' }))).json()).access_token;
  const pp = await (await fetch(`${base}/apis/pg-sandbox/checkout/v2/pay`, json({ merchantOrderId: 'pp-1', amount: 50000, paymentFlow: { type: 'PG_CHECKOUT' } }, { authorization: `O-Bearer ${token}` }))).json();
  await payPage(new URL(pp.redirectUrl).pathname);

  // Cashfree
  const cf = await (await fetch(`${base}/pg/orders`, json({ order_id: 'cf-1', order_amount: 500, order_currency: 'INR', customer_details: { customer_id: 'cust_1', customer_phone: '9999999999' } }, { 'x-client-id': 'TEST_SANDPAY_APP_ID', 'x-client-secret': 'cfsk_ma_test_sandpay_secret', 'x-api-version': '2023-08-01' }))).json();
  await payPage(`/_sandpay/pay/cashfree/${cf.payment_session_id}`);

  // PayU
  const fields = { key: 'sp_test_key', txnid: 'payu-1', amount: '500.00', productinfo: 'shirt', firstname: 'Asha', email: 'a@example.com', phone: '9999999999', surl: 'http://127.0.0.1:3000/ok', furl: 'http://127.0.0.1:3000/fail' };
  const hash = createHash('sha512').update([fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email, '', '', '', '', '', '', '', '', '', '', 'sp_test_salt'].join('|')).digest('hex');
  const payu = await fetch(`${base}/_payment`, form({ ...fields, hash }));
  await payPage(payu.headers.get('location'));

  // Paytm
  const body = { requestType: 'Payment', mid: 'SANDPAYTEST0000001', orderId: 'ptm-1', txnAmount: { value: '500.00', currency: 'INR' }, userInfo: { custId: 'C1' } };
  const signature = await PaytmChecksum.generateSignature(JSON.stringify(body), 'SandPayPaytmKey1');
  const init = await (await fetch(`${base}/theia/api/v1/initiateTransaction?mid=${body.mid}&orderId=ptm-1`, json({ body, head: { signature } }))).json();
  await payPage(`/_sandpay/pay/paytm/${init.body.txnToken}`);

  await sandpay.tick();
  const paid = events.filter((e) => e.state === 'paid');
  for (const [gateway, reference] of [['razorpay', 'rzp-1'], ['phonepe', 'pp-1'], ['cashfree', 'cf-1'], ['payu', 'payu-1'], ['paytm', 'ptm-1']]) {
    assert.ok(paid.some((e) => e.gateway === gateway && e.reference === reference), `${gateway} paid webhook missing: ${JSON.stringify(events)}`);
  }
});
