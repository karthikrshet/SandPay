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
