# ADR 0007 — Ten more gateways, shared paths and recurring payments

Date: 2026-11-30 · Status: accepted · Extends ADR 0005

## Context

Merchants asked for the rest of the Indian market (CCAvenue, Easebuzz, Instamojo, Juspay,
Pine Labs Plural, Zaakpay, BillDesk, Airpay) and the two global gateways Indian SaaS uses
for international cards (Stripe, PayPal), plus UPI AutoPay / e-mandates, payment links,
settlement reports and a way to rehearse gateway outages.

ADR 0005 assumed disjoint URL spaces. That no longer holds: Juspay's `/orders/:id` and
`/session` collide with dashboard routes, Stripe's `/v1/refunds` with Razorpay's, and
PayPal's `/v2/payments/...` sits next to Instamojo's `/v2/payments/:id/`.

## Decision

- **Prefix when a gateway's SDK accepts a base path** (Juspay at `/juspay`, Pine Labs at
  `/api`, Stripe also at `/stripe/v1` for stripe-python and curl).
- **Route by credential when the SDK only takes a host.** stripe-node cannot add a path,
  so Stripe is also served on `/v1` behind a Fastify constraint strategy (`sandpayApi`)
  derived from the `Authorization` header: `sk_test_`/`rk_test_` keys reach Stripe,
  everything else falls through to Razorpay. A server test pins the behaviour.
- **Serve at the real paths otherwise** (PayPal at the root, with `/paypal` as an alias);
  static segments win over Instamojo's parameters in find-my-way.
- **Never set a not-found handler in an unprefixed scope**; it hijacks other gateways' 404s.
- **Mandates and links are orders.** `@sandpay/gateway-kit` models a mandate as an order
  with `meta.kind = 'mandate'` (the customer's authorisation is its payment) and each debit
  as an order with `meta.kind = 'mandate_debit'`; links are `meta.kind = 'link'` orders that
  accept partial payments. Everything stays in the event log, so persistence, replay and
  time travel need nothing new, and each gateway only writes its own wire format on top.
  Razorpay keeps its richer engine subscriptions and payment links.
- **Merchant-initiated debits pick outcomes by amount** (paise `.51` fail, `.52` pend),
  then by the simulator odds, because there is no customer to press a button.
- **Approximations are explicit.** Where public docs are thin (Airpay) or a scheme cannot
  run offline (PayPal's RSA webhook certificates → HMAC verified through
  `verify-webhook-signature`), the guide and `docs/compat.md` say so.
- **Outage mode** is per gateway and reuses the API-fault machinery (`degraded` = 50 % 5xx
  + 2 s latency, `down` = 503 everywhere including pay pages).

## Consequences

- `sandpay compat` runs 5 scenarios × 15 gateways; adding a gateway means a provider
  package, one line in `server/src/gateways.ts` and a compat driver.
- The Postman collection and the control API's OpenAPI spec are generated or checked in
  tests, so they cannot drift from the code.
- Any future gateway that shares `/v1` must not accept `sk_`/`rk_` credentials.
