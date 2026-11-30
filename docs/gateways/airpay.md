# Airpay on SandPay (approximate)

Use `http://127.0.0.1:4010` instead of `https://payments.airpay.co.in`.

| Setting | Demo value |
| --- | --- |
| Merchant id | `SANDPAYTEST` |
| Username / password | `sandpayuser` / `sandpaypass` |
| Secret | `sandpay_airpay_secret` |

- `privatekey = sha256(secret@username:|:password)`
- `checksum = sha256(sha256(username~:~password)@<fields>YYYY-MM-DD)` with the IST date
  (SandPay also accepts the neighbouring dates)
- responses carry `ap_SecureHash = crc32(TRANSACTIONID:APTRANSACTIONID:AMOUNT:TRANSACTIONSTATUS:MESSAGE:mercid:username)`

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /pay/index.php` | browser form; `returnUrl` (or the credential's) receives the result |
| `POST /order/verify.php` | XML status: `TRANSACTIONSTATUS` `200` success, `211` processing, `400` failed, `401` dropped |
| `POST /order/refund.php` | `ap_transactionid`, `amount`, optional `merchant_refund_id` |

IPNs post the same fields as the return. This emulator follows Airpay's PHP kit; field
names and codes are approximations — check them against your Airpay docs.
