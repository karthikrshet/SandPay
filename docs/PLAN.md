# SandPay build plan

SandPay grew out of LocalPay (a Razorpay emulator). This plan covers the multi-gateway
work; each phase ends with a gate that must pass before the next starts.

## Phase 1 — Foundation (done)
Port LocalPay; gateways and merchant references in core; pending payments; all payment
methods; order meta; per-gateway webhook routing. **Gate:** all LocalPay tests still pass.

## Phase 2 — Gateways (done)
PhonePe PG v2, Cashfree PG, PayU India and Paytm PG providers; shared gateway-kit, UPI
and hosted page packages. **Gate:** every provider has unit tests per module and a full
checkout → status → refund flow test; signatures round-trip with each gateway's published
algorithm (Paytm verified with the official `paytmchecksum` library).

## Phase 3 — Chaos and simulator (done)
Nine per-order chaos presets, connection-reset API faults, payment simulator odds,
scheduled resolutions in `engine.beforeTick`. **Gate:** server end-to-end tests for each preset.

## Phase 4 — Developer experience (done)
Razorpay-style dashboard with Gateways page, chaos control and simulator; CLI flags;
`sandpay compat`; multi-gateway webhook example; docs per gateway. **Gate:** compat suite
25/25 on all five gateways in CI.

## Phase 5 — Fidelity (next)
Record real sandbox traffic per gateway, scrub it, and replay it as contract fixtures so
endpoints move from **partial** to **supported** in docs/compat.md.

## Phase 6 — Breadth (next)
PhonePe AutoPay and UPI mandates across gateways; Cashfree payment links and settlements;
PayU standing instructions; SDK shims for PhonePe and Cashfree Node SDKs.
