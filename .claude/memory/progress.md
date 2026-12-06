# Progress

## Done (2026-12-06)
- Per-gateway shop examples for PhonePe, Cashfree, PayU and Paytm, in Express (examples/express/<gateway>.js, #1–#4) and FastAPI (examples/fastapi/<gateway>.py, #5–#8). Each confirms the result server-side after the return, verifies webhooks and de-duplicates them, and is tested against a real SandPay; the FastAPI tests run in the existing example-fastapi job on ports 8012–8015.

## Done (2026-11-30)
- Ten more gateways: CCAvenue, Easebuzz, Instamojo, Juspay (/juspay), Pine Labs Plural (/api), Zaakpay, BillDesk v1.2 JOSE, Airpay (approximate), Stripe (/stripe/v1 and /v1 by sk_test_ key), PayPal (root + /paypal). Compat: 75/75.
- Gateway outage mode (up/degraded/down) from CLI, admin API and dashboard.
- Recurring: gateway-kit mandates + links; PhonePe Autopay, Cashfree subscriptions + links, PayU SI + invoices, Paytm subscriptions + links.
- Settlement reports (admin API JSON/CSV, dashboard card).
- Dev kit: shim-node per-gateway URLs + stripeOptions, Python shim, Postman collection (generated, Newman-checked), OpenAPI for the control API (test-synced).
- examples/failover: retries, backoff, circuit breaker, tested with outage mode.

- v0.1.0 released on GitHub with CLI and shim tarballs (github-release workflow); README walkthrough GIF from scripts/record-walkthrough.js.

## Next
- Publish to npm when the maintainer approves (manual run of the Release workflow), then switch docs back to `npx sandpay`.
- Record real sandbox traffic for the new gateways; Stripe Customers/PaymentMethods; PayPal AUTHORIZE.
- Razorpay-side UPI mandates via the gateway-kit model for consistency.


## Done (2026-11-29)
- Ported LocalPay (Razorpay emulator) as the SandPay foundation.
- Core: gateways, merchant references, order meta, pending payments, all payment methods, beforeTick hooks.
- Providers: PhonePe PG v2, Cashfree PG, PayU India, Paytm PG, each with routes, auth, errors, webhooks and tests.
- Hosted pay page with all nine methods and chaos; Razorpay checkout gained the same methods and a pending scenario.
- Server: all gateways from one engine; per-gateway webhook routing and signing; chaos presets; payment simulator.
- Dashboard: Razorpay-style navy sidebar, Gateways page, gateway filters, chaos control, resolve-pending buttons, simulator settings.
- CLI: --gateways, --odds, --webhook-gateway, reset faults, `sandpay compat`.
- Compat suite: 5 scenarios × 5 gateways, all passing.

## Next
- Record real sandbox traffic per gateway and move endpoints from partial to supported.
- PhonePe AutoPay and Razorpay-style UPI mandates on the other gateways.
- Docs site pages per gateway; README demo video.

## Blockers
- 2026-11-30 · Changesets' Version PR needs "Allow GitHub Actions to create pull requests" (repo setting; needs the maintainer). npm publish is now manual-only.
- 2026-11-30 · Docs deploy fails: GitHub Pages is not enabled for karthikrshet/SandPay (repo setting; needs the maintainer).
