# CCAvenue on SandPay

Post the encrypted checkout form to `http://127.0.0.1:4010/transaction/transaction.do?command=initiateTransaction`
instead of `https://test.ccavenue.com/transaction/transaction.do`. Server APIs live at
`/apis/servlet/DoWebTrans`, as on `apitest.ccavenue.com`.

| Setting | Demo value |
| --- | --- |
| Merchant id | `SANDPAYTEST1` |
| Access code | `AVSP00SANDPAYTEST` |
| Working key | `SANDPAYCCAVENUEWORKINGKEY0000001` |

Every payload is AES-128-CBC encrypted with key `md5(working key)` and IV `00 01 … 0f`,
hex encoded — the same as CCAvenue's kits.

## Endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /transaction/transaction.do?command=initiateTransaction` | form `encRequest`, `access_code`; redirects to the pay page |
| `POST /apis/servlet/DoWebTrans` `command=orderStatusTracker` | `enc_request` → `status=0&enc_response=…` |
| `… command=refundOrder` | `reference_no`, `refund_amount`, `refund_ref_no` |
| `… command=getRefundDetails` | refund status per `reference_no` |

After the attempt the browser posts `encResp` and `orderNo` to `redirect_url` (success) or
`cancel_url`. Webhooks (the "dynamic event notification") post the same `encResp` form.

## What is approximate

Field names follow CCAvenue's integration kit; not recorded from a live sandbox.
