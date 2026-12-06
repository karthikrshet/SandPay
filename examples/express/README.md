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

## PayU

`payu.js` is the same shop on PayU's hosted checkout (`_payment`).

```bash
pnpm -w sandpay -g payu \
  --webhook http://127.0.0.1:3000/webhooks/payu --webhook-gateway payu   # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 pnpm start:payu                       # terminal 2
```

What it shows:

- The server sets the amount and signs the request,
  `sha512(key|txnid|amount|productinfo|firstname|email|udf1..udf5||||||SALT)`; the browser
  only auto-posts the signed form.
- The customer returns as a POST to `surl`/`furl`. The shop checks the reverse hash and
  that the amount is exactly the string it sent (`499.00`), then confirms with
  `verify_payment` before marking anything paid. A result edited after signing is refused.
- Webhooks carry the same fields and reverse hash, so they are verified the same way, and
  repeats are ignored.
- The public callback routes are rate-limited (`express-rate-limit`), generously enough
  for webhook bursts.

Unset `SANDPAY_URL` and set `PAYU_KEY` / `PAYU_SALT` to use PayU's test environment.

## Paytm

`paytm.js` is the same shop on Paytm's payment page (Initiate Transaction and
`showPaymentPage`).

```bash
pnpm -w sandpay -g paytm \
  --webhook http://127.0.0.1:3000/webhooks/paytm --webhook-gateway paytm   # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 pnpm start:paytm                        # terminal 2
```

What it shows:

- The server sets the amount and signs `initiateTransaction` with the merchant key; the
  browser only posts the `txnToken` to `showPaymentPage`.
- The customer returns as a POST to `callbackUrl`. The shop verifies `CHECKSUMHASH` with
  the official `paytmchecksum` library and that the amount is the one it asked for, then
  confirms with the signed order status API: `TXN_SUCCESS` is paid, `PENDING` stays open.
- Webhooks carry the same signed fields and are verified the same way, and repeats are
  ignored. The public callback routes are rate-limited.

Unset `SANDPAY_URL` and set `PAYTM_MID` / `PAYTM_MERCHANT_KEY` / `PAYTM_WEBSITE` to use
Paytm's staging gateway.
