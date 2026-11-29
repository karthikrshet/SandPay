// Starts SandPay and the example shop for the browser tests (Playwright webServer).
// Run: node --experimental-strip-types examples/express/e2e-servers.js
import { createSandPay } from '@sandpay/server';
import { createShop } from './server.js';

const sandpayPort = Number(process.env.SANDPAY_PORT ?? 4011);
const shopPort = Number(process.env.SHOP_PORT ?? 3011);

// E2E_ADMIN_TOKEN lets the browser tests open the dashboard; random otherwise.
const sandpay = await createSandPay({ port: sandpayPort }, process.env.E2E_ADMIN_TOKEN ? { adminToken: process.env.E2E_ADMIN_TOKEN } : {});
const sandpayUrl = await sandpay.listen();
const shop = createShop({ SANDPAY_URL: sandpayUrl });
// Test-only page: a merchant page whose CSP forbids inline styles.
shop.app.get('/strict-csp', (_req, res) => {
  res
    .set('content-security-policy', `default-src 'self'; script-src 'self' ${sandpayUrl} 'unsafe-inline'; connect-src ${sandpayUrl}; style-src 'self'`)
    .type('html')
    .send(`<!doctype html><html><body><button id="open">Open</button>
<script src="${sandpayUrl}/v1/checkout.js"></script>
<script>document.getElementById('open').addEventListener('click', () => { new Razorpay({ key: 'rzp_test_SandPayDemo001', order_id: 'order_DoesNotExist00' }).open(); });</script>
</body></html>`);
});
shop.app.listen(shopPort, '127.0.0.1', () => {
  sandpay.webhookTargets.push({ id: 'shop', url: `http://127.0.0.1:${shopPort}/webhooks`, secret: 'sandpay_webhook_secret' });
  console.log(`SandPay ${sandpayUrl} · shop http://127.0.0.1:${shopPort} · dashboard ${sandpay.dashboardUrl(sandpayUrl)}`);
});
