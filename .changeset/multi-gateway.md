---
"sandpay": minor
---

SandPay now emulates five gateways from one server: Razorpay, PhonePe PG v2, Cashfree PG,
PayU India and Paytm PG, each with its own auth, error envelopes and signed webhooks.
Hosted pay pages offer every payment method (UPI intent/collect/QR, cards, netbanking,
wallets, card EMI, cardless EMI, pay later, bank transfer, apps). New: per-order chaos
presets, a payment simulator (`--odds`), connection-reset faults, a Razorpay-style
dashboard with a Gateways page, and `sandpay compat`, a cross-gateway compatibility suite.
