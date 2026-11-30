# Easebuzz on SandPay

Use `http://127.0.0.1:4010` instead of `https://testpay.easebuzz.in` (and the dashboard
APIs on `testdashboard.easebuzz.in`).

| Setting | Demo value |
| --- | --- |
| Key | `SANDPAYTESTKEY` |
| Salt | `SANDPAYTESTSALT` |

Request hash: `sha512(key|txnid|amount|productinfo|firstname|email|udf1|…|udf10|salt)`.
Reverse hash on responses: `sha512(salt|status|udf10|…|udf1|email|firstname|productinfo|amount|txnid|key)`.

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /payment/initiateLink` | returns `{ status: 1, data: access_key }` |
| `GET /pay/{access_key}` | the pay page |
| `POST /transaction/v1/retrieve` | by `txnid`; `sha512(key|txnid|amount|email|phone|salt)` |
| `POST /transaction/v2/refund` | by `easebuzz_id`, `merchant_refund_id` |
| `POST /refund/v1/retrieve` | refunds of a transaction |

The browser posts the result (with the reverse hash) to `surl` or `furl`; webhooks post the
same fields.
