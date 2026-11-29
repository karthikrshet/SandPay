# ADR 0005 — One engine, many gateways

Date: 2026-11-29 · Status: accepted · Supersedes the single-provider part of ADR 0004

## Context

LocalPay emulated Razorpay only. Indian merchants commonly integrate two or three
gateways (PhonePe for UPI, Cashfree or PayU as backup, Paytm for wallets) and need to test
failover and consistency between them. ADR 0004 made providers plug-ins but the server
loaded one at a time.

## Decision

- One server and one engine serve every enabled gateway at once. Gateways have disjoint
  URL spaces (`/v1`, `/apis/pg-sandbox`, `/pg`, `/_payment`, `/theia`…), so an SDK only
  changes its host.
- Core records `gateway` on orders and payments (absent = Razorpay, so old event logs
  replay unchanged) and provider-only request fields in `order.meta`.
- The webhook dispatcher routes each event to targets of its own gateway and signs with
  that gateway's scheme; providers can add per-order callback URLs (Cashfree notify_url).
- Non-Razorpay gateways share one hosted pay page (`@sandpay/hosted`); the provider only
  decides how the customer returns (redirect, auto-post form, result page).
- Shared helpers (hashing, rupee parsing, outcomes, chaos presets, simulator) live in
  `@sandpay/gateway-kit`, which depends only on core.

## Consequences

- A cross-gateway compatibility suite (`@sandpay/compat`, `sandpay compat`) can drive all
  gateways through their public APIs and compare results.
- Adding a gateway is a new package plus one line in `server/src/gateways.ts`.
- Razorpay-specific admin views stay Razorpay-shaped, with `gateway` added.
