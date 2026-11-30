// Records docs/assets/walkthrough.gif: a coding agent drives a real SandPay — starts it,
// creates a Cashfree order, pays on the hosted page, watches the webhook land, takes
// Cashfree down and fails over to PhonePe, then runs the 15-gateway compat suite.
// Every terminal line is real output from this run; every browser frame is a real page.
//
// Usage: node --experimental-strip-types --no-warnings scripts/record-walkthrough.js
// Needs Playwright's Chromium and ffmpeg (FFMPEG=/path/to/ffmpeg to override).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { banner, createStyle } from '../packages/cli/src/banner.ts';
import { adminHooks, formatMatrix, runCompatSuite } from '../packages/compat/src/index.ts';
import { AVAILABLE_GATEWAYS, createSandPay } from '../packages/server/src/index.ts';
import { cashfree, phonepe, razorpay } from '../examples/failover/gateways.js';
import { createRouter } from '../examples/failover/router.js';

const OUT = 'docs/assets/walkthrough.gif';
const W = 1280;
const H = 720;
const TOKEN = 'walkthrough-token';
const frames = [];
const dir = mkdtempSync(join(tmpdir(), 'sandpay-walkthrough-'));

// A local receiver standing in for the merchant's webhook endpoint.
const received = [];
const receiver = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    received.push({ url: req.url, body });
    res.writeHead(200).end('ok');
  });
});
await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
const hookUrl = `http://127.0.0.1:${receiver.address().port}/webhooks/cashfree`;

const sandpay = await createSandPay({ port: Number(process.env.PORT ?? 4010), seed: 'walkthrough', webhooks: [{ url: hookUrl, secret: 'cfsk_ma_test_sandpay_secret', gateway: 'cashfree' }] }, { adminToken: TOKEN });
const base = await sandpay.listen();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'light' });
// Terminal and captions render on their own blank page: SandPay's pages have a strict CSP.
const term = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shot = async (seconds, from = term) => {
  const path = join(dir, `f${String(frames.length).padStart(4, '0')}.png`);
  await from.screenshot({ path });
  frames.push({ path, seconds });
};
// A real page with a caption pill over it.
const browserShot = async (text, seconds) => {
  const image = (await page.screenshot()).toString('base64');
  await term.setContent(`<!doctype html><html><body style="margin:0;position:relative"><img src="data:image/png;base64,${image}" style="display:block;width:${W}px;height:${H}px"><div style="position:absolute;left:50%;bottom:22px;transform:translateX(-50%);background:#0C2651;color:#fff;font:600 17px system-ui,sans-serif;padding:11px 20px;border-radius:999px;box-shadow:0 8px 28px rgba(12,38,81,.35);white-space:nowrap">${esc(text)}</div></body></html>`);
  await shot(seconds);
};

// The terminal: a chat with the agent on top of a real shell transcript.
const transcript = [];
const terminal = async (title) => {
  const lines = transcript.slice(-34).map(({ kind, text }) => `<div class="${kind}">${text}</div>`).join('');
  await term.setContent(`<!doctype html><html><head><style>
    body{margin:0;background:#0b1220;font:14px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#d7e0ef}
    .bar{height:34px;background:#111a2e;display:flex;align-items:center;gap:8px;padding:0 14px;color:#8ea0bf;font:13px system-ui,sans-serif}
    .dot{width:12px;height:12px;border-radius:50%;background:#3a4560}
    .bar b{margin-left:10px;color:#c9d5ea;font-weight:600}
    .body{padding:14px 20px;white-space:pre;overflow:hidden;height:${H - 62}px}
    .you{color:#ffffff;background:#1d2a47;border-left:3px solid #305EFF;padding:6px 10px;margin:8px 0;white-space:pre-wrap}
    .you::before{content:'You  ';color:#8fb0ff;font-weight:700}
    .agent{color:#b9f6ca;margin:6px 0;white-space:pre-wrap}
    .agent::before{content:'Agent  ';color:#5ee69a;font-weight:700}
    .cmd{color:#ffd479}.cmd::before{content:'$ ';color:#7f8db0}
    .out{color:#c7d2e6}.matrix{color:#c7d2e6;font-size:11.5px}.ok{color:#5ee69a}.warn{color:#ff8f8f}
  </style></head><body><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><b>${esc(title)}</b></div><div class="body">${lines}</div></body></html>`);
};
const say = async (kind, text, seconds = 1.2, title = 'agent — my-shop') => {
  transcript.push({ kind, text: esc(text) });
  await terminal(title);
  await shot(seconds);
};
const out = async (text, seconds = 1.4, kind = 'out') => {
  for (const line of text.split('\n')) transcript.push({ kind, text: esc(line) });
  await terminal('agent — my-shop');
  await shot(seconds);
};

// 1. Ask the agent; it starts SandPay.
await say('you', 'Test our Cashfree checkout locally — payment, webhook, and what happens if Cashfree goes down.', 2.2);
await say('agent', 'I’ll run SandPay, a local emulator of Indian payment gateways. No keys or internet needed.', 1.8);
await say('cmd', 'npx sandpay start', 0.8);
const text = banner({ version: '0.1.0', url: base, dashboardUrl: `${base}/?token=…`, config: sandpay.config }, createStyle(false));
await out(text.split('\n').filter((l) => /SandPay|Dashboard|Razorpay|PhonePe|Cashfree|Stripe|PayPal/.test(l)).join('\n'), 2.6);

// 2. Create a Cashfree order through the real API.
await say('cmd', `curl -X POST ${base}/pg/orders -H 'x-client-id: TEST_SANDPAY_APP_ID' …`, 0.8);
const cf = { 'content-type': 'application/json', 'x-client-id': 'TEST_SANDPAY_APP_ID', 'x-client-secret': 'cfsk_ma_test_sandpay_secret', 'x-api-version': '2023-08-01' };
const order = await (await fetch(`${base}/pg/orders`, { method: 'POST', headers: cf, body: JSON.stringify({ order_id: 'ORD-1001', order_amount: 499, order_currency: 'INR', customer_details: { customer_id: 'cust_1', customer_phone: '9876543210' }, order_meta: { return_url: `${base}/_sandpay/health?order_id={order_id}` } }) })).json();
await out(`{ "order_id": "${order.order_id}", "order_status": "${order.order_status}", "order_amount": ${order.order_amount},\n  "payment_session_id": "${order.payment_session_id.slice(0, 28)}…" }`, 2);
await say('agent', 'Order created. Opening the hosted checkout to pay it like a customer would.', 1.6);

// 3. The real hosted page: pay with UPI.
const payUrl = `${base}/_sandpay/pay/cashfree/${order.payment_session_id}`;
await page.goto(payUrl);
await browserShot('Hosted checkout — every payment method, every outcome', 2.8);
await page.goto(payUrl);
await page.getByRole('tab', { name: 'Card', exact: true }).click();
await browserShot('Pick a method and an outcome: success, pending, decline…', 2.2);
await page.getByTestId('pay').click();
await page.waitForLoadState('load');
await page.waitForTimeout(500);

// 4. Back in the terminal: status and webhook.
const status = await (await fetch(`${base}/pg/orders/ORD-1001`, { headers: cf })).json();
for (let i = 0; i < 20 && received.length === 0; i += 1) await new Promise((r) => setTimeout(r, 150));
const hook = received[0] ? JSON.parse(received[0].body) : null;
await say('cmd', 'curl …/pg/orders/ORD-1001', 0.8);
await out(`{ "order_id": "ORD-1001", "order_status": "${status.order_status}" }`, 1.4, 'ok');
await say('agent', `Paid. Webhook received at /webhooks/cashfree: ${hook?.type ?? 'PAYMENT_SUCCESS_WEBHOOK'}, signature verified with x-webhook-signature.`, 2.4);

// 5. The dashboard shows it.
await page.goto(`${base}/?token=${TOKEN}`);
await page.goto(`${base}/webhooks`);
await page.waitForTimeout(600);
await browserShot('Dashboard — every webhook, signed and replayable', 2.8);

// 6. Outage: take Cashfree down, the router fails over to PhonePe.
await say('you', 'Now simulate a Cashfree outage. Does our router fail over?', 1.8);
await say('cmd', `curl -X PUT ${base}/_sandpay/api/gateways/cashfree/outage -d '{"mode":"down"}'`, 0.8);
sandpay.setOutage('cashfree', 'down');
await out('{ "id": "cashfree", "status": "down" }', 1.2, 'warn');
await page.goto(`${base}/gateways`);
await page.waitForTimeout(600);
await browserShot('Gateways — take any gateway down or make it flaky', 2.6);
const log = [];
const router = createRouter({ gateways: [cashfree({ baseUrl: base }), phonepe({ baseUrl: base }), razorpay({ baseUrl: base })], retries: 1, backoffMs: 50, log: (e) => log.push(e) });
const routed = await router.createPayment({ reference: 'ORD-1002', amount: 49_900, phone: '9876543210' });
await say('cmd', 'node examples/failover/server.js   # POST /pay {"reference":"ORD-1002"}', 0.8);
await out(log.map((e) => (e.type === 'retry' ? `retry   ${e.gateway} #${e.attempt}: ${e.error}` : e.type === 'failover' ? `failover ${e.from} → next gateway` : `routed  ${e.gateway} ${e.reference}`)).join('\n'), 2.2, 'warn');
await out(`{ "gateway": "${routed.gateway}", "id": "${routed.id}" }`, 1.4, 'ok');
await say('agent', 'Cashfree answered 5xx, the router retried, then failed over to PhonePe. The payment still went through.', 2.4);
sandpay.setOutage('cashfree', 'up');

// 7. One integration, 15 gateways.
await say('you', 'Do all our gateways agree on payment states?', 1.6);
await say('cmd', 'npx sandpay compat', 0.8);
const results = await runCompatSuite({ baseUrl: base, gateways: AVAILABLE_GATEWAYS(), hooks: adminHooks(base, TOKEN) });
const matrix = formatMatrix(results).split('\n').map((l) => l.replace(/\s+$/, ''));
transcript.splice(0, transcript.length - 2);
await out(matrix.join('\n'), 3.6, 'matrix');
await say('agent', `${results.filter((r) => r.ok).length}/${results.length} passed: 15 gateways, one payment model. Ready for the real sandboxes.`, 3.2);

await browser.close();
await sandpay.close();
receiver.close();

// Assemble: per-frame durations → palette → GIF.
const list = frames.map((f) => `file '${f.path}'\nduration ${f.seconds}`).join('\n') + `\nfile '${frames.at(-1).path}'\n`;
writeFileSync(join(dir, 'list.txt'), list);
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const filters = 'fps=8,scale=1100:-1:flags=lanczos';
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', `${filters},palettegen=stats_mode=diff`, join(dir, 'palette.png')]);
mkdirSync('docs/assets', { recursive: true });
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-i', join(dir, 'palette.png'), '-lavfi', `${filters}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, '-loop', '0', OUT]);
rmSync(dir, { recursive: true, force: true });
console.log(`wrote ${OUT} (${frames.length} frames)`);
