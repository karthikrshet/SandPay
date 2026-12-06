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
