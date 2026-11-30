import os
import types
import unittest

import sandpay_shim as shim


class SandPayShimTest(unittest.TestCase):
    def test_gateway_urls(self):
        self.assertEqual(shim.sandpay_url("cashfree", "http://localhost:4010/"), "http://localhost:4010/pg")
        self.assertEqual(shim.sandpay_url("phonepe", "http://localhost:4010/v1"), "http://localhost:4010/apis/pg-sandbox")
        self.assertEqual(set(shim.sandpay_urls("http://localhost:4010")), set(shim.GATEWAY_BASES))

    def test_rejects_bad_input(self):
        with self.assertRaises(ValueError):
            shim.base_url("ftp://x")
        with self.assertRaises(KeyError):
            shim.sandpay_url("square")

    def test_environment_and_sdk_helpers(self):
        os.environ["SANDPAY_URL"] = "http://sandpay.local:9000"
        try:
            stripe = shim.point_stripe(types.SimpleNamespace(api_base=None))
            self.assertEqual(stripe.api_base, "http://sandpay.local:9000/stripe")
            client = shim.point_razorpay(types.SimpleNamespace(base_url=None))
            self.assertEqual(client.base_url, "http://sandpay.local:9000")
        finally:
            del os.environ["SANDPAY_URL"]


if __name__ == "__main__":
    unittest.main()
