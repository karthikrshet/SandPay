# Instamojo on SandPay

Use `http://127.0.0.1:4010` instead of `https://test.instamojo.com`.

| Setting | Demo value |
| --- | --- |
| Client id | `test_sandpay_client` |
| Client secret | `test_sandpay_secret` |
| Private salt | `sandpay_instamojo_salt` |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /oauth2/token/` | `client_credentials` → Bearer token |
| `POST /v2/payment_requests/` | returns `longurl` to the pay page |
| `GET /v2/payments/{id}/` | payment status |
| `POST /v2/payments/{id}/refund/` | |
| `GET /v2/refunds/{id}/` | |

After the attempt the customer returns to `redirect_url` with `payment_id`,
`payment_status` and `payment_request_id`. Webhooks post the payment fields with a `mac`:
HMAC-SHA1 of the values sorted by key, separated by `|`, keyed with the private salt.
