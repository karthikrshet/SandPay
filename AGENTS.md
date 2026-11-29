# AGENTS.md — SandPay

SandPay is a local, offline emulator of Indian payment gateways for testing: Razorpay,
PhonePe, Cashfree, PayU and Paytm, from one engine and one dashboard.
It never moves money, never calls a real gateway, and never accepts live credentials.

## Before you start
1. Read .claude/memory/progress.md and decisions.md.
2. Check docs/compat.md for the endpoint you are touching.
3. The full build plan is docs/PLAN.md. Do not start a phase until the previous
   phase's gate has passed.

## Commands
- pnpm install · pnpm lint · pnpm typecheck · pnpm test
- pnpm test:compat — contract tests: replay fixtures/requests/core.json against SandPay
- pnpm check-secrets · pnpm scrub-fixtures <path> · pnpm record-fixtures <spec> (maintainer only)
- pnpm build — checkout.js, dashboard, the bundled `sandpay` CLI and the Node shim
- pnpm test:e2e — Playwright browser tests (needs pnpm build first)
- pnpm sandpay [start|status|reset|time|compat] — run the CLI from source
- pnpm sandpay compat — run the cross-gateway compatibility suite on a running server
- pnpm smoke:package — pack, install and run `sandpay` like a user (after pnpm build)
- pnpm --filter sandpay-docs build — docs site
- pnpm changeset — record a user-visible change
- pnpm spike — Phase 0 SDK base-URL spike (scripts/spike)

## Packages
- gateway-kit — shared helpers for non-Razorpay providers: hashing, rupee parsing, outcomes,
  chaos presets, payment simulator, scheduled resolutions, Fastify fault hooks
- upi — VPA rules, upi:// intents, QR codes
- hosted — the hosted pay page (all payment methods, chaos) used by PhonePe, Cashfree, PayU, Paytm
- provider-phonepe, provider-cashfree, provider-payu, provider-paytm — one plug-in per gateway
- compat — cross-gateway compatibility suite and state normalisers
- core — entities, state machines, event log, engine (orders, payments, refunds, customers,
  payment links, plans/subscriptions, disputes, settlements), clock, ids, provider contract
- provider-razorpay — the Razorpay plug-in: routes, schemas, errors, signatures, webhook
  format, checkout API, hosted link/subscription pages
- webhooks — dispatcher (retries, replay, fault injection, SSRF guard)
- scenarios — YAML scenario parser, runner and gallery
- server — wires an engine, a provider, webhooks, the dashboard API and checkout.js
- checkout (Preact, browser), dashboard (React, browser), cli (`sandpay`), shims (Node SDK)

## Architecture rules
- packages/core has zero imports from other packages.
- Wire format lives only in provider packages (plug-ins, ADR 0004 and 0005). Core knows
  `gateway` and `meta` on orders, never a gateway's field names.
- Providers depend on core, gateway-kit, upi and hosted only — never on each other.
- webhooks and scenarios import only @sandpay/core; browser bundles import no server package.
- All time comes from core/clock; never call Date.now() directly.
- All IDs come from core/ids; never generate IDs inline.
- Every state change emits an event through core/events first (engine `emit()`).
- Events carry full snapshots of every entity they change; state is a fold of the log.
- Time-driven work is derived from state in `tick()`, never from in-memory timers, so it
  survives restarts and time travel: refund processing, link expiry, subscription renewals
  and retries (scheduled from the missed charge, not "now"), dispute deadlines, settlements.
- Magic values apply to the amount charged at that moment (see guides/test-values).
- The import and Date.now() rules are enforced by ESLint (eslint.config.js).

## Conventions
- TypeScript strict, no `any`. Zod schema for every request body.
- Amounts are integers in paise. Never use floats for money.
- Each provider answers in its own error envelope (Razorpay error object, PhonePe
  {success,code,message}, Cashfree {message,code,type}, PayU {status,msg}, Paytm resultInfo).
- Rupee amounts (Cashfree, PayU, Paytm) are parsed with gateway-kit rupeesToPaise, never parseFloat.
- Signatures are compared with gateway-kit safeEqual (constant time).
- Tests: unit next to source (*.test.ts); contract tests in fixtures/.
- Relative imports use the .ts extension (Node type stripping + rewriteRelativeImportExtensions).
- Only erasable TypeScript syntax: no enums, no namespaces, no constructor parameter properties.
- Conventional Commits; one changeset per user-visible change.
- Node 22+ (Node 20 is end-of-life). CI runs Node 22 and 24.

## Never
- Never add a gateway's logo or wordmark. The Razorpay-style palette (navy #0C2651, blue
  #305EFF, ADR 0006) is fine; every page keeps the TEST MODE banner and SandPay's own mark.
- No inline styles or scripts in the dashboard or hosted pages (their CSPs forbid them).
- Never accept live credentials (rzp_live_, non-TEST Cashfree apps, prod PayU keys…).
- Never log secrets or full request headers.
- Never commit fixtures that have not passed scripts/scrub-fixtures.
- Never copy text from any gateway's documentation into this repo.

## Definition of done
Tests pass · compat.md updated · changeset added · docs page updated ·
progress.md updated.
