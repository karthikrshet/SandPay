# FastAPI example

The same shop as the Express example, in Python. `razorpay.Client` takes `base_url`, so
pointing it at SandPay is one argument.

```bash
pip install -r requirements.txt
pnpm -w sandpay --webhook http://127.0.0.1:8000/webhooks      # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 uvicorn app:app --port 8000   # terminal 2
```

Tests (they need a SandPay on 127.0.0.1:4010 that sends webhooks to port 8011):

```bash
pip install -r requirements-dev.txt
pnpm -w sandpay --webhook http://127.0.0.1:8011/webhooks &
pytest
```

## PhonePe

`phonepe.py` is the PhonePe Standard Checkout (v2) shop from the Express example, in
Python.

```bash
pnpm -w sandpay -g phonepe \
  --webhook http://127.0.0.1:8000/webhooks/phonepe --webhook-gateway phonepe \
  --webhook-secret merchant:callback-pass                               # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 uvicorn phonepe:app --port 8000         # terminal 2
```

- The return to `merchantUrls.redirectUrl` carries no result, so the shop asks the order
  status API; `PENDING` stays open.
- The webhook's `Authorization` header is SHA-256 of `username:password`, checked with
  `hmac.compare_digest`; repeats are ignored.
- The O-Bearer token is cached until shortly before `expires_at`.

`test_phonepe.py` runs with the other tests (`pytest`) against the same SandPay; it pays
through the hosted page and checks webhooks with signed payloads.

## Cashfree

`cashfree.py` is the Cashfree Payment Gateway (2023-08-01) shop from the Express example, in
Python.

```bash
pnpm -w sandpay -g cashfree \
  --webhook http://127.0.0.1:8000/webhooks/cashfree --webhook-gateway cashfree \
  --webhook-secret cfsk_ma_test_sandpay_secret                          # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 uvicorn cashfree:app --port 8000        # terminal 2
```

- Rupees (`order_amount: 499`) are set on the server.
- The return URL carries only the order id: the shop fetches the order and, while it is
  `ACTIVE`, its payments. A `FAILED` or `USER_DROPPED` attempt fails it; otherwise it stays
  pending.
- Webhooks are base64 HMAC-SHA256 of `x-webhook-timestamp` + the raw body, checked with
  `hmac.compare_digest`; repeats are ignored.

Against Cashfree's sandbox the page opens through the Cashfree JS SDK instead.
