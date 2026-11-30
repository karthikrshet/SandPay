# Juspay on SandPay

Juspay's paths (`/session`, `/orders/:id`) collide with SandPay's dashboard routes, so they
live under **`/juspay`**: use `http://127.0.0.1:4010/juspay` instead of
`https://sandbox.juspay.in`.

| Setting | Demo value |
| --- | --- |
| API key | `SANDPAYTESTAPIKEY` (Basic auth, empty password) |
| Merchant id | `sandpay_test` (`x-merchantid` header) |
| Response key | `sandpay_response_key` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /juspay/session` | HyperCheckout session: `payment_links.web` and `sdk_payload` |
| `POST /juspay/orders` | create an order |
| `GET /juspay/orders/{order_id}` | status (`NEW`, `PENDING_VBV`, `CHARGED`, `AUTHORIZATION_FAILED`, …) |
| `POST /juspay/orders/{order_id}/refunds` | `unique_request_id`, `amount` |

The return URL gets `order_id`, `status` and `signature` (HMAC-SHA256, base64, over the
sorted, URL-encoded parameters, keyed with the response key). Webhooks use Basic auth.
