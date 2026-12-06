# Express example

A one-file shop (`server.js`) that takes test payments through SandPay.

```bash
pnpm -w sandpay --webhook http://127.0.0.1:3000/webhooks   # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 pnpm start            # terminal 2
```

Open http://127.0.0.1:3000, press **Buy**, then pick a scenario in the checkout popup.

What it shows:

- Orders are created on the server; the browser never decides the amount.
- The checkout signature is verified with a constant-time comparison.
- Webhooks are verified over the **raw** body and de-duplicated by `X-Razorpay-Event-Id`.
- Goods are released only on `payment.captured` / `order.paid`. `payment.authorized`
  means the money is blocked, not received; try the **Authorize only** scenario.

Unset `SANDPAY_URL` and set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` /
`RAZORPAY_WEBHOOK_SECRET` to run the same code against Razorpay test mode.

## PhonePe

`phonepe.js` is the same shop on PhonePe's Standard Checkout (v2).

```bash
pnpm -w sandpay -g phonepe \
  --webhook http://127.0.0.1:3000/webhooks/phonepe --webhook-gateway phonepe \
  --webhook-secret merchant:callback-pass                     # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 pnpm start:phonepe          # terminal 2
```

What it shows:

- The return to `merchantUrls.redirectUrl` is a plain GET with no result in it, so the
  shop asks the **order status API** before showing anything. Try **Leave pending**: the
  order stays open instead of being marked failed.
- The webhook's `Authorization` header is SHA-256 of `username:password`, compared in
  constant time; repeats are ignored.
- The O-Bearer token is cached until shortly before `expires_at`.

Unset `SANDPAY_URL` and set `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`,
`PHONEPE_CALLBACK_USER` and `PHONEPE_CALLBACK_PASS` to use PhonePe's UAT sandbox.

## Cashfree

`cashfree.js` is the same shop on Cashfree Payment Gateway (API version 2023-08-01).

```bash
pnpm -w sandpay -g cashfree \
  --webhook http://127.0.0.1:3000/webhooks/cashfree --webhook-gateway cashfree \
  --webhook-secret cfsk_ma_test_sandpay_secret                # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 pnpm start:cashfree         # terminal 2
```

What it shows:

- Cashfree takes **rupees** (`order_amount: 499`), set on the server.
- The return to `order_meta.return_url` carries only the order id. The shop fetches the
  order and, while it is still `ACTIVE`, its payments: a `FAILED` or `USER_DROPPED`
  attempt fails the order, anything else stays pending.
- Webhooks are verified as base64 HMAC-SHA256 of `x-webhook-timestamp` + the raw body with
  the secret key, in constant time, and repeats are ignored.

Against SandPay the shop redirects straight to the payment page. Unset `SANDPAY_URL` and set
`CASHFREE_CLIENT_ID` / `CASHFREE_CLIENT_SECRET` to use Cashfree's sandbox, where the page
opens through the Cashfree JS SDK instead.
