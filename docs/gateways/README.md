# Gateways

SandPay emulates 15 payment gateways — 13 Indian and 2 global — from one server and one
dashboard. Each speaks its own wire format, auth scheme and webhook signature.

| Gateway | Base path | Guide |
| --- | --- | --- |
| Razorpay | `/v1` | [../compat.md](../compat.md) |
| PhonePe PG v2 | `/apis/pg-sandbox` | [phonepe.md](phonepe.md) |
| Cashfree PG | `/pg` | [cashfree.md](cashfree.md) |
| PayU India | `/_payment`, `/merchant/postservice.php` | [payu.md](payu.md) |
| Paytm PG | `/theia/api/v1`, `/v3/order/status` | [paytm.md](paytm.md) |
| CCAvenue | `/transaction/transaction.do`, `/apis/servlet/DoWebTrans` | [ccavenue.md](ccavenue.md) |
| Easebuzz | `/payment/initiateLink`, `/transaction/v1/retrieve` | [easebuzz.md](easebuzz.md) |
| Instamojo | `/oauth2/token/`, `/v2` | [instamojo.md](instamojo.md) |
| Juspay | `/juspay` | [juspay.md](juspay.md) |
| Pine Labs Plural | `/api` | [pinelabs.md](pinelabs.md) |
| Zaakpay (MobiKwik) | `/api/paymentTransact/V8`, `/checkTxn`, `/updateTxn` | [zaakpay.md](zaakpay.md) |
| BillDesk (v1.2 JOSE) | `/payments/ve1_2` | [billdesk.md](billdesk.md) |
| Airpay | `/pay/index.php`, `/order/verify.php` | [airpay.md](airpay.md) |
| Stripe | `/stripe/v1`, or `/v1` with an `sk_test_` key | [stripe.md](stripe.md) |
| PayPal | `/v1/oauth2/token`, `/v2/checkout/orders`, `/v2/payments` | [paypal.md](paypal.md) |

Choose which run with `--gateways razorpay,phonepe` (all by default).

## Recurring payments and payment links

| Gateway | Mandates (UPI AutoPay, cards, eNACH) | Payment links |
| --- | --- | --- |
| Razorpay | subscriptions (`/v1/subscriptions`) | `/v1/payment_links` |
| PhonePe | Autopay: setup, notify, redeem ≥ 24 h later, cancel | — (PhonePe has none) |
| Cashfree | `/pg/subscriptions` (inline plans), `…/pay`, `…/manage` | `/pg/links` |
| PayU | `_payment` with `si=1` + `si_details`; `si_transaction`, `check_mandate_status`, `mandate_revoke` | `create_invoice`, `expire_invoice` |
| Paytm | `/subscription/create`, `checkStatus`, `renew`, `cancel` | `/link/create`, `fetch`, `fetchTransaction`, `expire` |

Debits need no customer, so tests choose the outcome by amount: paise ending in **.51**
fail (insufficient funds) and **.52** stay pending; anything else follows the simulator
odds. PhonePe enforces NPCI's 24-hour pre-debit notice — use time travel
(`sandpay time advance 1d`).

## Settlement reports

`GET /_sandpay/api/reports/settlements?gateway=cashfree&format=csv` (or Settlements →
Download CSV on the dashboard) lists every captured payment and settled refund with fee,
tax, net, settlement id and UTR, plus per-gateway totals in the JSON form.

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
