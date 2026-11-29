# SandPay GitHub Action

Starts [SandPay](../README.md) in the background so your tests can create orders,
pay them and receive signed webhooks without Razorpay keys or network access.

```yaml
- uses: karthikrshet/sandpay/action@v0
  id: sandpay
  with:
    webhook: http://127.0.0.1:3000/webhooks
    scenario: 01-happy-path   # optional; fails the step if the scenario fails
- run: npm test
  env:
    SANDPAY_URL: ${{ steps.sandpay.outputs.url }}
    RAZORPAY_KEY_ID: ${{ steps.sandpay.outputs.key-id }}
    RAZORPAY_KEY_SECRET: ${{ steps.sandpay.outputs.key-secret }}
```

`SANDPAY_URL` is also exported to later steps. Inputs: `version`, `port`, `webhook`
(one URL per line), `webhook-secret`, `args` (extra `sandpay start` flags), `scenario`.
