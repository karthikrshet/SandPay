# ADR 0006 — Razorpay-style look, SandPay's own brand

Date: 2026-11-29 · Status: accepted · Supersedes the 2026-10-19 palette decision

## Decision

The dashboard, checkout and hosted pages use a Razorpay-style palette: deep navy
(`#0C2651`) for navigation and order summaries, and Razorpay's current brand blue
(`#305EFF`) for actions. White text on `#305EFF` passes WCAG AA; the older `#3395FF` does
not, so it is used only for accents.

## Guard rails

- Never a gateway's logo, wordmark or name as branding: SandPay's own "S" mark everywhere.
- Every page carries a TEST MODE banner and an "independent, not affiliated" line, so a
  SandPay page cannot pass for a real payment page.
- Hosted pages are served only by a local SandPay and refuse non-http(s) redirect targets.
