// The hosted pay page in a real browser: accessible, keyboard-friendly, and every method
// completes. Uses the SandPay started by examples/express/e2e-servers.js.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const SANDPAY = 'http://127.0.0.1:4011';
const CF = { 'x-client-id': 'TEST_SANDPAY_APP_ID', 'x-client-secret': 'cfsk_ma_test_sandpay_secret', 'x-api-version': '2023-08-01' };

async function cashfreeSession(request, id) {
  const res = await request.post(`${SANDPAY}/pg/orders`, { headers: CF, data: { order_id: id, order_amount: 1499, order_currency: 'INR', customer_details: { customer_id: 'cust_e2e', customer_phone: '9999999999' } } });
  return (await res.json()).payment_session_id;
}

test('the hosted pay page passes axe on desktop and mobile', async ({ page, request }) => {
  const session = await cashfreeSession(request, `e2e_axe_${Date.now()}`);
  for (const viewport of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`${SANDPAY}/_sandpay/pay/cashfree/${session}`);
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  }
});

test('arrow keys move between method tabs and pay later completes', async ({ page, request }) => {
  const id = `e2e_bnpl_${Date.now()}`;
  const session = await cashfreeSession(request, id);
  await page.goto(`${SANDPAY}/_sandpay/pay/cashfree/${session}`);
  await page.getByRole('tab', { name: 'UPI' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Card', exact: true })).toBeFocused();
  await page.getByRole('tab', { name: 'Pay Later' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Pay Later' })).toBeVisible();
  await page.getByLabel('Pay Later provider').selectOption('simpl');
  await page.getByTestId('pay').click();
  await expect(page.getByTestId('result')).toContainText('succeeded');
  const payments = await (await request.get(`${SANDPAY}/pg/orders/${id}/payments`, { headers: CF })).json();
  expect(payments[0]).toMatchObject({ payment_status: 'SUCCESS', payment_group: 'pay_later', payment_method: { pay_later: { provider: 'simpl' } } });
});

test('mandate, payment link and global gateway pages pass axe', async ({ page, request }) => {
  const stamp = Date.now();
  const subscription = await (await request.post(`${SANDPAY}/pg/subscriptions`, { headers: { ...CF, 'x-api-version': '2025-01-01' }, data: { subscription_id: `e2e_sub_${stamp}`, customer_details: { customer_phone: '9999999999' }, plan_details: { plan_name: 'Monthly', plan_type: 'ON_DEMAND', plan_max_amount: 999 } } })).json();
  const link = await (await request.post(`${SANDPAY}/pg/links`, { headers: CF, data: { link_id: `e2e_link_${stamp}`, link_amount: 250, link_purpose: 'Workshop', customer_details: { customer_phone: '9999999999' } } })).json();
  const session = await (await request.post(`${SANDPAY}/stripe/v1/checkout/sessions`, { headers: { authorization: 'Bearer sk_test_sandpay_demo_key' }, form: { mode: 'payment', success_url: 'http://127.0.0.1:4011/_sandpay/health', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '1500' } })).json();
  for (const url of [subscription.sandpay_authorization_url, link.link_url, session.url]) {
    await page.goto(url);
    await expect(page.getByTestId('pay')).toBeVisible();
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  }
});

test('a Stripe Checkout Session pays in the browser and lands on success_url', async ({ page, request }) => {
  const session = await (await request.post(`${SANDPAY}/stripe/v1/checkout/sessions`, { headers: { authorization: 'Bearer sk_test_sandpay_demo_key' }, form: { mode: 'payment', success_url: 'http://127.0.0.1:4011/_sandpay/health?session_id={CHECKOUT_SESSION_ID}', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '2500' } })).json();
  await page.goto(session.url);
  await page.getByRole('tab', { name: 'Card', exact: true }).click();
  await page.getByTestId('pay').click();
  await expect(page).toHaveURL(new RegExp(`session_id=${session.id}`));
  const after = await (await request.get(`${SANDPAY}/stripe/v1/checkout/sessions/${session.id}`, { headers: { authorization: 'Bearer sk_test_sandpay_demo_key' } })).json();
  expect(after).toMatchObject({ status: 'complete', payment_status: 'paid' });
});
