// Proves the router with SandPay's chaos: take Cashfree down → PhonePe gets the payment;
// degrade it → retries; repeated failures open the breaker; a 4xx stops instead of failing over.
import assert from 'node:assert/strict';
import { afterAll as after, beforeAll as before, beforeEach, test } from 'vitest';
import { createSandPay } from '@sandpay/server';
import { cashfree, phonepe, razorpay } from './gateways.js';
import { createRouter } from './router.js';

let sandpay;
let baseUrl;
let clock = 0;

before(async () => {
  sandpay = await createSandPay({ port: 0, gateways: ['razorpay', 'phonepe', 'cashfree'] }, { dashboardDir: null });
  baseUrl = await sandpay.listen();
});
after(() => sandpay.close());
beforeEach(() => {
  for (const g of ['razorpay', 'phonepe', 'cashfree']) sandpay.setOutage(g, 'up');
  clock = 0;
});

let seq = 0;
const payment = () => ({ reference: `FO-${++seq}`, amount: 49_900, phone: '9876543210' });
const router = (options = {}) => {
  const events = [];
  const r = createRouter({ gateways: [cashfree({ baseUrl }), phonepe({ baseUrl }), razorpay({ baseUrl })], backoffMs: 1, timeoutMs: 1000, now: () => clock, sleep: () => Promise.resolve(), log: (e) => events.push(e), ...options });
  return { ...r, events };
};

test('uses the first gateway when it is healthy', async () => {
  const r = router();
  const result = await r.createPayment(payment());
  assert.equal(result.gateway, 'cashfree');
  assert.match(result.url, /\/_sandpay\/pay\/cashfree\//);
  assert.deepEqual(result.tried, []);
});

test('fails over to PhonePe when Cashfree is down, after retrying', async () => {
  sandpay.setOutage('cashfree', 'down');
  const r = router({ retries: 2 });
  const result = await r.createPayment(payment());
  assert.equal(result.gateway, 'phonepe');
  assert.equal(r.events.filter((e) => e.type === 'retry' && e.gateway === 'cashfree').length, 3);
  assert.match(result.tried[0].error, /cashfree/);
  // The customer can actually pay on the fallback.
  const paid = await fetch(result.url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'method=upi&outcome=success', redirect: 'manual' });
  assert.ok(paid.status < 400);
});

test('falls through to Razorpay when two gateways are down', async () => {
  sandpay.setOutage('cashfree', 'down');
  sandpay.setOutage('phonepe', 'down');
  const result = await router({ retries: 0 }).createPayment(payment());
  assert.equal(result.gateway, 'razorpay');
  assert.match(result.checkout.order_id, /^order_/);
});

test('opens the circuit after repeated failures and closes it after the cooldown', async () => {
  sandpay.setOutage('cashfree', 'down');
  const r = router({ retries: 0, failureThreshold: 2, cooldownMs: 10_000 });
  await r.createPayment(payment());
  await r.createPayment(payment());
  assert.equal(r.breakerState('cashfree'), 'open');
  const skipped = await r.createPayment(payment());
  assert.deepEqual(skipped.tried[0], { gateway: 'cashfree', skipped: 'circuit open' });
  sandpay.setOutage('cashfree', 'up');
  clock = 10_000;
  assert.equal(r.breakerState('cashfree'), 'half-open');
  const recovered = await r.createPayment(payment());
  assert.equal(recovered.gateway, 'cashfree');
  assert.equal(r.breakerState('cashfree'), 'closed');
});

test('a degraded gateway (5xx and 2 s latency) times out or errors, and the payment fails over', async () => {
  sandpay.setOutage('cashfree', 'degraded');
  const r = router({ retries: 1, timeoutMs: 400 });
  const started = Date.now();
  for (let i = 0; i < 2; i += 1) assert.equal((await r.createPayment(payment())).gateway, 'phonepe');
  assert.ok(r.events.some((e) => e.type === 'retry' && /timed out|HTTP 5|Internal|unavailable/i.test(e.error)));
  assert.ok(Date.now() - started < 5_000);
});

test('a 4xx is our bug: it stops instead of failing over', async () => {
  const r = router();
  await assert.rejects(r.createPayment({ reference: 'bad ref with spaces!', amount: 49_900, phone: '9876543210' }), (error) => error.retryable === false && error.gateway === 'cashfree');
});

test('reports every gateway when all are down', async () => {
  for (const g of ['razorpay', 'phonepe', 'cashfree']) sandpay.setOutage(g, 'down');
  await assert.rejects(router({ retries: 0 }).createPayment(payment()), /all gateways failed: cashfree .*phonepe .*razorpay/);
});
