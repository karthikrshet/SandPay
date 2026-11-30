# PayU India on SandPay

Post your checkout form to `http://127.0.0.1:4010/_payment` instead of
`https://test.payu.in/_payment`, and call `http://127.0.0.1:4010/merchant/postservice.php?form=2`
for server APIs.

| Setting | Demo value |
| --- | --- |
| key | `sp_test_key` |
| salt | `sp_test_salt` |

## Checkout

The form needs `key, txnid, amount, productinfo, firstname, email, phone, surl, furl, hash`
(optional `udf1`–`udf5`). The hash is
`sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT)`.
A wrong hash shows PayU's error page. After the attempt the browser POSTs the result to
`surl` (success) or `furl` (failure or pending), with the reverse hash
`sha512(SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key)`.
Always verify it before trusting the post.

## postservice commands

Signed with `sha512(key|command|var1|SALT)`:

| Command | Arguments |
| --- | --- |
| `verify_payment` | `var1` = txnids separated by `|` |
| `cancel_refund_transaction` | `var1` = mihpayid, `var2` = your refund token, `var3` = amount |
| `check_action_status` | `var1` = request_id from the refund |

## Webhooks

Targets with `gateway: "payu"` receive the same urlencoded fields as the browser post
(`payment.success`, `payment.failure`) plus refund webhooks. Verify the `hash` field.

## Standing instructions and invoices

Post `_payment` with `si=1` and `si_details` (`billingAmount`, `billingCycle`,
`billingInterval`, `paymentStartDate`, `paymentEndDate`): the payment authorises a mandate
and its `mihpayid` is the `authpayuid`. Postservice commands (same hash):

| Command | var1 |
| --- | --- |
| `si_transaction` | JSON `authpayuid`, `amount`, `txnid` |
| `check_mandate_status` / `mandate_revoke` | JSON `authPayuId` |
| `create_invoice` | JSON `amount`, `txnid`, `productinfo`, `firstname`, `email`, `phone`, `validation_period` → `URL` |
| `expire_invoice` | the invoice `txnid` |

Paid invoices show up in `verify_payment` like any transaction.
