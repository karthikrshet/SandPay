# PayPal on SandPay

Use `http://127.0.0.1:4010` instead of `https://api-m.sandbox.paypal.com` (also served
under `/paypal`).

| Setting | Demo value |
| --- | --- |
| Client id | `SandPaySandboxClientId` |
| Secret | `SandPaySandboxSecret` |
| Webhook id | `SANDPAYWEBHOOK0001` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /v1/oauth2/token` | Basic `client:secret`, `grant_type=client_credentials` |
| `POST /v2/checkout/orders` | `intent: CAPTURE`, one purchase unit; `payer-action` (or `approve`) link |
| `GET /v2/checkout/orders/:id` | `CREATED` / `PAYER_ACTION_REQUIRED` → `APPROVED` → `COMPLETED` |
| `POST /v2/checkout/orders/:id/capture` | `422 INSTRUMENT_DECLINED` with a `redirect` link when the buyer's funding failed |
| `GET /v2/payments/captures/:id` | |
| `POST /v2/payments/captures/:id/refund` | partial or full; `invoice_id` |
| `GET /v2/payments/refunds/:id` | |
| `POST /v1/notifications/verify-webhook-signature` | answers `SUCCESS` / `FAILURE` |

The buyer returns to `return_url?token=<order id>&PayerID=…` or `cancel_url?token=…`.
`PayPal-Request-Id` makes POSTs idempotent.

## What is approximate

- SandPay settles the buyer's payment when they approve; the capture call reveals the
  result (and `INSTRUMENT_DECLINED` sends them back to approve again).
- Webhooks (`PAYMENT.CAPTURE.COMPLETED`, `.DECLINED`, `.REFUNDED`) are signed with
  HMAC-SHA256 instead of PayPal's RSA certificate (`paypal-auth-algo:
  SANDPAY-HMAC-SHA256`). Verify them through `verify-webhook-signature`, as PayPal
  recommends; local certificate verification will not work.
- `intent: AUTHORIZE` is not emulated.
