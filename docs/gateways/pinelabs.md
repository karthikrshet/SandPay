# Pine Labs Plural on SandPay

Use `http://127.0.0.1:4010/api` instead of `https://pluraluat.v2.pinepg.in/api`.

| Setting | Demo value |
| --- | --- |
| Client id | `sandpay-test-client` |
| Client secret | `sandpay_plural_secret` |
| Merchant id | `SANDPAYUAT01` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /api/auth/v1/token` | `client_credentials` → `access_token`, `expires_at` |
| `POST /api/checkout/v1/orders` | hosted checkout: `order_id`, `redirect_url` |
| `GET /api/pay/v1/orders/{order_id}` | `CREATED`, `PENDING`, `PROCESSED`, `FAILED`, `CANCELLED`, `PARTIALLY_REFUNDED`, `REFUNDED` |
| `PUT /api/pay/v1/orders/{order_id}/cancel` | unpaid orders only |
| `POST /api/pay/v1/refunds/{order_id}` | `merchant_order_reference`, `refund_amount` |
| `GET /api/pay/v1/refunds/{refund_id}` | SandPay convenience for refund status |

Amounts are paise objects: `{ "value": 50000, "currency": "INR" }`. The customer returns to
`callback_url` with `order_id`, `status` and `signature` (hex HMAC-SHA256 of
`order_id=…&status=…`). Webhooks (`ORDER_PROCESSED`, `ORDER_FAILED`, `REFUND_PROCESSED`,
`REFUND_FAILED`) are signed Standard Webhooks style: `webhook-id`, `webhook-timestamp`,
`webhook-signature: v1,<base64 HMAC-SHA256 of id.timestamp.body>`.

## What is approximate

Modelled on Plural's v2 docs; not recorded from the UAT environment.
