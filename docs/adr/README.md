# Architecture decision records

One file per decision: `NNNN-short-title.md` with Status, Context, Decision, Consequences.
When an ADR is accepted, add a one-line summary to .claude/memory/decisions.md.

| ADR | Decision |
| --- | --- |
| 0001 | Fastify as the HTTP server |
| 0002 | The event log is the store; SQLite deferred |
| 0003 | How SDKs connect to SandPay |
| 0004 | Providers are plug-ins |
| [0005](0005-multi-gateway.md) | One engine, many gateways |
| [0006](0006-razorpay-style-ui.md) | Razorpay-style look, SandPay's own brand |
| [0007](0007-more-gateways-and-recurring.md) | Ten more gateways, shared paths and recurring payments |
