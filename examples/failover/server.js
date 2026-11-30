// POST /pay {"reference":"ORD-1","amount":49900,"phone":"9876543210"} → where to send the
// customer, chosen by the failover router. Start SandPay first (npx sandpay start
// --gateways all), then: SANDPAY_URL=http://127.0.0.1:4010 node server.js
import { createServer } from 'node:http';
import { cashfree, phonepe, razorpay } from './gateways.js';
import { createRouter } from './router.js';

const baseUrl = process.env.SANDPAY_URL ?? 'http://127.0.0.1:4010';
const router = createRouter({ gateways: [cashfree({ baseUrl }), phonepe({ baseUrl }), razorpay({ baseUrl })], log: (e) => console.log(JSON.stringify(e)) });

const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/pay') return res.writeHead(404).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  try {
    const { reference, amount, phone = '9999999999' } = JSON.parse(body);
    const result = await router.createPayment({ reference, amount, phone });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
  } catch (error) {
    res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: error.message, tried: error.tried ?? [] }));
  }
});
server.listen(Number(process.env.PORT ?? 3005), '127.0.0.1', () => console.log(`failover router on http://127.0.0.1:${server.address().port}`));
