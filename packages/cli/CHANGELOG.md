# sandpay

## 0.1.0

### Minor Changes

- [`f2d7bb0`](https://github.com/karthikrshet/SandPay/commit/f2d7bb02860c1a11edb6db426840a0280cf06d9b) Thanks [@karthikrshet](https://github.com/karthikrshet)! - Ten more gateways: CCAvenue, Easebuzz, Instamojo, Juspay, Pine Labs Plural, Zaakpay,
  BillDesk (v1.2 JOSE), Airpay, Stripe and PayPal — 15 in all, every one in `sandpay compat`.
  Recurring payments: PhonePe Autopay (with the 24-hour pre-debit notice), Cashfree
  subscriptions, PayU standing instructions and Paytm subscriptions; payment links on
  Cashfree, PayU and Paytm. Gateway outage mode (`--outage`, dashboard switch), per-gateway
  settlement reports (CSV/JSON), a failover routing example, SDK shims for every gateway
  (Node and Python), a Postman collection and an OpenAPI spec for the control API.

- [`c4dd21d`](https://github.com/karthikrshet/SandPay/commit/c4dd21d9df4450dcdb000c6642e72c7365008220) Thanks [@karthikrshet](https://github.com/karthikrshet)! - SandPay now emulates five gateways from one server: Razorpay, PhonePe PG v2, Cashfree PG,
  PayU India and Paytm PG, each with its own auth, error envelopes and signed webhooks.
  Hosted pay pages offer every payment method (UPI intent/collect/QR, cards, netbanking,
  wallets, card EMI, cardless EMI, pay later, bank transfer, apps). New: per-order chaos
  presets, a payment simulator (`--odds`), connection-reset faults, a Razorpay-style
  dashboard with a Gateways page, and `sandpay compat`, a cross-gateway compatibility suite.
