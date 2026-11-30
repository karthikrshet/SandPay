# @sandpay/shim-node

Points the official Razorpay Node SDK at a local [SandPay](https://github.com/karthikrshet/sandpay)
server. The SDK has no host option, so this sets the base URL on its HTTP client and turns
"server not running" into a readable error.

```js
import Razorpay from 'razorpay';
import { pointAtSandPay } from '@sandpay/shim-node';

const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
if (process.env.SANDPAY_URL) pointAtSandPay(razorpay, process.env.SANDPAY_URL);
```

`createSandPayClient(Razorpay, { baseUrl, key_id, key_secret })` builds a pointed client in
one call, defaulting to `$SANDPAY_URL` and SandPay's demo key.

Independent project, not affiliated with or endorsed by Razorpay. Tested with razorpay 2.9.8.

## Every gateway

`sandpayUrl(gateway)` returns the base URL each gateway's SDK or HTTP client should use, and
`stripeOptions()` the host options for stripe-node (SandPay answers it on `/v1` when the
request carries an `sk_test_` key):

```js
import Stripe from 'stripe';
import { sandpayUrl, stripeOptions } from '@sandpay/shim-node';

const stripe = new Stripe('sk_test_sandpay_demo_key', stripeOptions());
const cashfreeBase = sandpayUrl('cashfree'); // http://127.0.0.1:4010/pg
```

## Python

[`python/sandpay_shim.py`](python/sandpay_shim.py) is a dependency-free module with the
same map (`sandpay_url("cashfree")`), plus `point_stripe(stripe)` for stripe-python and
`point_razorpay(client)` for razorpay-python. Copy it into your project.
