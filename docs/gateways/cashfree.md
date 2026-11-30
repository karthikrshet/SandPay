# Cashfree PG on SandPay

Point the Cashfree SDK or your HTTP client at `http://127.0.0.1:4010/pg` instead of
`https://sandbox.cashfree.com/pg`. Every call needs `x-client-id`, `x-client-secret` and
`x-api-version` (`2022-09-01`, `2023-08-01` or `2025-01-01`).

| Setting | Demo value |
| --- | --- |
| x-client-id | `TEST_SANDPAY_APP_ID` |
| x-client-secret | `cfsk_ma_test_sandpay_secret` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /pg/orders` | amounts in rupees; returns `payment_session_id` |
| `GET /pg/orders/{order_id}` | `order_status`: `ACTIVE`, `PAID`, `EXPIRED`, `TERMINATED` |
| `PATCH /pg/orders/{order_id}` | `{ "order_status": "TERMINATED" }` |
| `GET /pg/orders/{order_id}/payments` and `/payments/{cf_payment_id}` | |
| `POST /pg/orders/sessions` | Order Pay: UPI `collect` (resolves ~5 s later), `link` (intent URIs) and `qrcode`; other methods return a link to the pay page |
| `POST /pg/orders/{order_id}/refunds` | `refund_id`, `refund_amount` (rupees), `refund_speed` |
| `GET /pg/orders/{order_id}/refunds` and `/refunds/{refund_id}` | |

The hosted page for a session is `/_sandpay/pay/cashfree/{payment_session_id}`. After the
attempt the customer returns to `order_meta.return_url` with `{order_id}` replaced.

## Webhooks

Webhooks go to `order_meta.notify_url` and to any target with `gateway: "cashfree"`,
signed as `base64(HMAC-SHA256(x-webhook-timestamp + rawBody, secret key))` in
`x-webhook-signature`. Types: `PAYMENT_SUCCESS_WEBHOOK`, `PAYMENT_FAILED_WEBHOOK`,
`PAYMENT_USER_DROPPED_WEBHOOK`, `REFUND_STATUS_WEBHOOK`.

## Subscriptions and payment links

| Endpoint | Notes |
| --- | --- |
| `POST /pg/subscriptions` | inline `plan_details` (`ON_DEMAND` or `PERIODIC`); returns `subscription_session_id` and `sandpay_authorization_url` |
| `GET /pg/subscriptions/{subscription_id}` | `INITIALIZED`, `ACTIVE`, `ON_HOLD`, `CANCELLED`, `EXPIRED` |
| `POST /pg/subscriptions/pay` | charge: `payment_id`, `payment_amount`, `payment_type: CHARGE` |
| `GET /pg/subscriptions/{id}/payments/{payment_id}` | |
| `POST /pg/subscriptions/{id}/manage` | `action`: `CANCEL`, `PAUSE`, `ACTIVATE` |
| `POST /pg/links`, `GET /pg/links/{link_id}`, `POST …/cancel`, `GET …/orders` | `link_url` opens the pay page |

Webhooks: `SUBSCRIPTION_STATUS_CHANGED`, `SUBSCRIPTION_PAYMENT_SUCCESS`,
`SUBSCRIPTION_PAYMENT_FAILED` and `PAYMENT_LINK_EVENT`.

## What is approximate

Shapes follow Cashfree's public API reference for 2023-08-01; they are not recorded from
the live sandbox. `cf_*` ids are stable 10-digit numbers derived from SandPay ids.
