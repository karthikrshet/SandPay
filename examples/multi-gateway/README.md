# Multi-gateway webhooks example

One Node server (`webhooks.js`, no framework) that receives webhooks from all five
gateways at `/webhooks/<gateway>`, verifies each with that gateway's own scheme, and maps
them to one model: `{ gateway, reference, state }`.

| Gateway | How it is verified |
| --- | --- |
| Razorpay | `X-Razorpay-Signature` = HMAC-SHA256(raw body, webhook secret) |
| PhonePe | `Authorization` = SHA256(username:password) |
| Cashfree | `x-webhook-signature` = base64 HMAC-SHA256(timestamp + raw body, secret key) |
| PayU | `hash` field = SHA-512 reverse hash with your salt |
| Paytm | `CHECKSUMHASH` via the official `paytmchecksum` library |

```bash
pnpm -w sandpay \
  --webhook http://127.0.0.1:3000/webhooks/phonepe --webhook-gateway phonepe --webhook-secret merchant:callback-pass
node webhooks.js
```

`pnpm test` starts SandPay in-process, pays one order on every gateway through its own API
and checks all five webhooks verify and report `paid`.
