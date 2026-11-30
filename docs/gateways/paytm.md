# Paytm Payment Gateway on SandPay

Use `http://127.0.0.1:4010` as the host instead of `https://securegw-stage.paytm.in`.
Requests are signed with the official `paytmchecksum` algorithm: SandPay's implementation
is compatible, so the library works unchanged.

| Setting | Demo value |
| --- | --- |
| MID | `SANDPAYTEST0000001` |
| merchant key | `SandPayPaytmKey1` (16 bytes, as AES-128 needs) |
| website | `WEBSTAGING` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /theia/api/v1/initiateTransaction?mid=&orderId=` | returns `txnToken`; `head.signature` over `JSON.stringify(body)` |
| `GET or POST /theia/api/v1/showPaymentPage?mid=&orderId=` | with `txnToken`; redirects to the SandPay pay page |
| `POST /v3/order/status` | `TXN_SUCCESS`, `TXN_FAILURE`, `PENDING` with Paytm result codes |
| `POST /refund/apply` | `txnType: "REFUND"`, `txnId`, `refId`, `refundAmount` |
| `POST /v2/refund/status` | |

After the attempt the browser POSTs `ORDERID, TXNID, STATUS, RESPCODE, … CHECKSUMHASH` to
`callbackUrl`. Verify `CHECKSUMHASH` with `PaytmChecksum.verifySignature(params, key, hash)`.

## Webhooks

Targets with `gateway: "paytm"` receive the same params as an urlencoded S2S notification.

## Subscriptions and payment links

Signed like the other APIs:

| Endpoint | Notes |
| --- | --- |
| `POST /subscription/create?mid=&orderId=` | `NATIVE_SUBSCRIPTION`; returns `txnToken` (open with `showPaymentPage`) and `subscriptionId` |
| `POST /subscription/checkStatus` | `INIT`, `ACTIVE`, `REJECTED`, `CLOSED`, `EXPIRED` |
| `POST /subscription/renew` | a debit; the result comes from `/v3/order/status` |
| `POST /subscription/cancel` | |
| `POST /link/create`, `/link/fetch`, `/link/fetchTransaction`, `/link/expire` | FIXED links |
