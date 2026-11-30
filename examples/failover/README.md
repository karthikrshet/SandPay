# Failover routing example

A payment router that tries **Cashfree**, falls back to **PhonePe**, then **Razorpay**:

- retries network errors, timeouts, 429s and 5xx with exponential backoff;
- recovers an order that a timed-out request already created (Cashfree's 409 → fetch it);
- opens a per-gateway **circuit breaker** after repeated failures, then lets one trial
  request through after a cooldown (half-open);
- treats 4xx as a bug in our request and stops, instead of hiding it by failing over.

`failover.test.js` proves it against SandPay: it takes gateways down or degrades them with
**outage mode** (`sandpay.setOutage('cashfree', 'down')`, the same switch as the dashboard's
Gateways page and `PUT /_sandpay/api/gateways/cashfree/outage`).

```sh
sandpay start                             # in one terminal (see the main README to install)
SANDPAY_URL=http://127.0.0.1:4010 node server.js
curl -s localhost:3005/pay -d '{"reference":"ORD-1","amount":49900}'
```

Then flip Cashfree to **Down** on the dashboard's Gateways page and send another payment:
the response says `"gateway":"phonepe"` and lists what was tried.

Run the tests from the repository root: `pnpm vitest run examples/failover`.
