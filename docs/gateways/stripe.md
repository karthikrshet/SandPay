# Stripe on SandPay

SandPay serves Stripe's v1 API twice:

- `http://127.0.0.1:4010/stripe/v1/…` for clients that take a base URL with a path
  (stripe-python `stripe.api_base = "http://127.0.0.1:4010/stripe"`, curl);
- `http://127.0.0.1:4010/v1/…` for stripe-node, which only changes the host:
  `new Stripe(key, { host: '127.0.0.1', port: 4010, protocol: 'http' })`
  (or `stripeOptions()` from `@sandpay/shim-node`). Razorpay also lives on `/v1`; requests
  carrying an `sk_test_` key go to Stripe, the rest to Razorpay.

| Setting | Demo value |
| --- | --- |
| Secret key | `sk_test_sandpay_demo_key` (live keys are refused) |
| Webhook secret | `whsec_sandpay_demo` (or the target's own secret) |

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /v1/payment_intents` | `amount`, `currency`, `payment_method_types[]`, `metadata[…]`, `confirm` + `return_url` |
| `GET /v1/payment_intents/:id` | |
| `POST /v1/payment_intents/:id/confirm` | → `requires_action` with `next_action.redirect_to_url` |
| `POST /v1/payment_intents/:id/cancel` | |
| `POST /v1/checkout/sessions` | `mode=payment`, `line_items[][price_data]`, `success_url`, `cancel_url` |
| `GET /v1/checkout/sessions/:id`, `POST …/expire` | |
| `POST /v1/refunds`, `GET /v1/refunds/:id` | by `payment_intent` or `charge` |

Bodies are form-encoded with bracket keys, errors use Stripe's `{ error: { type, code,
param, message } }`, and `Idempotency-Key` replays the first response
(`idempotent-replayed: true`). Webhooks are Stripe Events (`payment_intent.succeeded`,
`payment_intent.payment_failed`, `checkout.session.completed`, `charge.refunded`,
`refund.failed`) signed with `Stripe-Signature: t=…,v1=…`, so
`stripe.webhooks.constructEvent` verifies them.

## What is approximate

Price/Product objects, Customers, PaymentMethods and Connect are not emulated
(`line_items[].price` is refused with a clear error). Card 3-D Secure is modelled by the
redirect step.
