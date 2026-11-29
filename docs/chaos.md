# Chaos engine

Production payment bugs come from timing, not from the happy path. SandPay can make any
order misbehave in one of these ways (dashboard → order → Chaos, or
`PUT /_sandpay/api/orders/{id}/chaos`):

| Preset | What your app sees |
| --- | --- |
| `pending` | Every payment stays pending until you resolve it |
| `late_success` | Pending, then succeeds 30 s later (emulator time) |
| `duplicate_webhook` | Every webhook arrives twice with the same id |
| `missing_webhook` | No webhook at all; only the status API knows |
| `late_webhook` | Webhooks wait 15 s, so the browser redirect wins the race |
| `status_timeout` | Status checks hang 3 s, then answer 504 |
| `status_reset` | Status checks drop the connection (network failure) |
| `double_payment` | A second payment races the first; one captures, one stays authorized |
| `refund_fails` | Refunds are accepted, then fail during processing |

Server-wide faults complement these:

- API: `--fault rate-limit=0.1,server-error=0.05,reset=0.05,api-delay=300`
  (429s, 500s, dropped connections and latency, in each gateway's own error envelope);
- webhooks: duplicates, reordering, delays, missing signatures and retries with backoff
  (5 s, 30 s, 2 min, 10 min) when your endpoint fails.

## Payment simulator

`--odds success=0.8,pending=0.1,failure=0.1` (or Settings → Payment simulator) makes the
"Auto" button on pay pages and server-to-server UPI collect requests draw their outcome
from those weights. Seeded with `--seed`, the draws are reproducible. Magic values still win.
