# sandpay

## 0.1.0

### Minor Changes

- f2d7bb0: Ten more gateways: CCAvenue, Easebuzz, Instamojo, Juspay, Pine Labs Plural, Zaakpay,
  BillDesk (v1.2 JOSE), Airpay, Stripe and PayPal — 15 in all, every one in `sandpay compat`.
  Recurring payments: PhonePe Autopay (with the 24-hour pre-debit notice), Cashfree
  subscriptions, PayU standing instructions and Paytm subscriptions; payment links on
  Cashfree, PayU and Paytm. Gateway outage mode (`--outage`, dashboard switch), per-gateway
  settlement reports (CSV/JSON), a failover routing example, SDK shims for every gateway
  (Node and Python), a Postman collection and an OpenAPI spec for the control API.
- c4dd21d: SandPay now emulates five gateways from one server: Razorpay, PhonePe PG v2, Cashfree PG,
  PayU India and Paytm PG, each with its own auth, error envelopes and signed webhooks.
  Hosted pay pages offer every payment method (UPI intent/collect/QR, cards, netbanking,
  wallets, card EMI, cardless EMI, pay later, bank transfer, apps). New: per-order chaos
  presets, a payment simulator (`--odds`), connection-reset faults, a Razorpay-style
  dashboard with a Gateways page, and `sandpay compat`, a cross-gateway compatibility suite.
