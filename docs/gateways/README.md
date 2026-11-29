# Gateways

SandPay emulates five Indian payment gateways from one server and one dashboard. Each
speaks its own wire format, auth scheme and webhook signature.

| Gateway | Base path | Guide |
| --- | --- | --- |
| Razorpay | `/v1` | [../compat.md](../compat.md) |
| PhonePe PG v2 | `/apis/pg-sandbox` | [phonepe.md](phonepe.md) |
| Cashfree PG | `/pg` | [cashfree.md](cashfree.md) |
| PayU India | `/_payment`, `/merchant/postservice.php` | [payu.md](payu.md) |
| Paytm PG | `/theia/api/v1`, `/v3/order/status` | [paytm.md](paytm.md) |

Choose which run with `--gateways razorpay,phonepe` (all by default).

## Payment methods

Every hosted page and the Razorpay checkout offer: UPI (intent, collect, QR), cards
(credit, debit, prepaid; Visa, MasterCard, RuPay, Amex, Diners), netbanking (10 banks),
wallets (Paytm, PhonePe, Amazon Pay, MobiKwik, Freecharge, Airtel, JioMoney), card EMI
(3–24 months), cardless EMI (ZestMoney, Fibe and bank lenders), pay later (LazyPay,
Simpl, ICICI, HDFC), bank transfer (NEFT, RTGS, IMPS) and app payments (CRED, Twid).
Each gateway reports them with its own names (PhonePe `paymentMode`, Cashfree
`payment_group`, PayU `mode`, Paytm `PAYMENTMODE`).

## Magic values

| Value | Result |
| --- | --- |
| UPI `success@sandpay` | success |
| UPI `failure@sandpay` | fails with insufficient funds |
| UPI `pending@sandpay` | stays pending |
| Card `4111 1111 1111 1111` | success |
| Card `4000 0000 0000 0002` | insufficient funds |
| Card `4000 0000 0000 0119` | bank down |
