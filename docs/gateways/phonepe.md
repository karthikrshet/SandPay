# PhonePe PG v2 on SandPay

SandPay emulates PhonePe's Standard Checkout (PG v2) API. Point your integration at
`http://127.0.0.1:4010/apis/pg-sandbox` instead of `https://api-preprod.phonepe.com/apis/pg-sandbox`.
The same routes are also served under `/apis/pg` and, for tokens, `/apis/identity-manager`,
so a production-configured SDK works with only the host changed.

| Setting | Demo value |
| --- | --- |
| client_id | `SANDPAYTEST_CLIENT` |
| client_secret | `sandpay_phonepe_secret` |
| client_version | `1` |
| merchantId (in callbacks) | `SANDPAYTESTMID` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /v1/oauth/token` | urlencoded `client_id`, `client_secret`, `client_version`, `grant_type=client_credentials`; returns an `O-Bearer` token valid for 1 hour |
| `POST /checkout/v2/pay` | creates an order; `redirectUrl` opens the SandPay pay page |
| `POST /checkout/v2/sdk/order` | mobile SDK flow; returns `orderId` and `token` |
| `GET /checkout/v2/order/{merchantOrderId}/status` | `details=true` lists every attempt; `errorContext=true` adds the failure context |
| `POST /payments/v2/refund` | `merchantRefundId`, `originalMerchantOrderId`, `amount` (paise) |
| `GET /payments/v2/refund/{merchantRefundId}/status` | |

Order states follow PhonePe: rely on the root `state` (`PENDING`, `COMPLETED`, `FAILED`).
Orders that pass `expireAt` without a payment report `FAILED` with `TIMED_OUT`.

## Callbacks

Configure a webhook target with `gateway: "phonepe"` and the secret `username:password`
(the credentials you would set on the PhonePe dashboard). SandPay sends
`Authorization: SHA256(username:password)` and these events:
`checkout.order.completed`, `checkout.order.failed`, `pg.refund.accepted`,
`pg.refund.completed`, `pg.refund.failed`.

```js
import { createHash, timingSafeEqual } from 'node:crypto';
const expected = createHash('sha256').update(`${USER}:${PASS}`).digest('hex');
const ok = timingSafeEqual(Buffer.from(req.headers.authorization), Buffer.from(expected));
```

## Autopay (UPI mandates)

| Endpoint | Notes |
| --- | --- |
| `POST /subscriptions/v2/setup` | `paymentFlow.type: SUBSCRIPTION_SETUP`, `merchantSubscriptionId`, `amountType`, `maxAmount`, `frequency`; returns `redirectUrl` |
| `GET /subscriptions/v2/{merchantSubscriptionId}/status` | `PENDING`, `ACTIVE`, `FAILED`, `CANCELLED`, `EXPIRED` |
| `POST /subscriptions/v2/notify` | pre-debit notice (`SUBSCRIPTION_REDEMPTION`) |
| `POST /subscriptions/v2/redeem` | allowed 24 h after notify — time-travel in tests |
| `GET /subscriptions/v2/order/{merchantOrderId}/status` | setup or redemption order |
| `POST /subscriptions/v2/{merchantSubscriptionId}/cancel` | 204 |

Callbacks: `subscription.setup.order.completed|failed`,
`subscription.redemption.order.completed|failed`.

## What is approximate

Response shapes are written from PhonePe's public documentation, not recorded from a
live sandbox. Error codes inside `detailedErrorCode` use common UPI codes (ZM, Z9, U30…).
