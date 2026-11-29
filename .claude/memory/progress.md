# Progress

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
- Examples for PhonePe, Cashfree, PayU and Paytm in Express and FastAPI.

## Blockers
- None.
