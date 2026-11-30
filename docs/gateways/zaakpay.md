# Zaakpay (MobiKwik) on SandPay

Use `http://127.0.0.1:4010` instead of `https://zaakstaging.zaakpay.com`.

| Setting | Demo value |
| --- | --- |
| Merchant identifier | `sandpaytestmerchant0000000000001` |
| Secret key | `sandpay_zaakpay_secret_key` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /api/paymentTransact/V8` | browser form; `checksum` = HMAC-SHA256 hex over `name=value&` of the non-empty fields, sorted |
| `POST /checkTxn?v=5` | form `data` (JSON) + `checksum` = HMAC-SHA256 hex of `data` |
| `POST /updateTxn` | refunds: `updateDesired` `14` (full) or `22` (partial), `merchantRefId` |

Amounts are paise strings. The browser posts `orderId`, `responseCode` (`100` success),
`responseDescription`, `pgTransId` and a `checksum` to `returnUrl`; push notifications send
the same fields.

## What is approximate

Response codes other than `100` and `230` are SandPay's choices.
