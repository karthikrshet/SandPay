# BillDesk (v1.2 JOSE) on SandPay

Use `http://127.0.0.1:4010` instead of `https://uat1.billdesk.com` (and
`pguat.billdesk.io`).

| Setting | Demo value |
| --- | --- |
| Merchant id (`mercid`) | `SANDPAYUAT` |
| Client id | `sandpayuat` |
| HMAC secret | `sandpay_billdesk_hmac_secret` |

Every request and response body is a compact **JWS** (HS256) with `clientid` in the
protected header, sent as `content-type: application/jose`, with `BD-Traceid` and
`BD-Timestamp` headers.

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /payments/ve1_2/orders/create` | returns `bdorderid` and a `redirect` link with `rdata` |
| `POST /u2/web/v1_2/embeddedsdk` | browser form `mercid`, `bdorderid`, `rdata` → pay page |
| `POST /payments/ve1_2/transactions/get` | `auth_status` `0300` success, `0399` failure, `0002` pending |
| `POST /payments/ve1_2/refunds/create` | `transactionid`, `refund_amount`, `merc_refund_ref_no` |
| `POST /payments/ve1_2/refunds/get` | by `refundid` or `merc_refund_ref_no` |

The browser posts `transaction_response` (a JWS of the transaction) to `ru`; webhooks send
the transaction or refund object as a JWS body.
