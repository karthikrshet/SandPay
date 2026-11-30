"""Point gateway SDKs and HTTP clients at a local SandPay server.

Copy this file into your project (it has no dependencies) or import it from a checkout:

    from sandpay_shim import sandpay_url, point_stripe

    CASHFREE_BASE = sandpay_url("cashfree")        # http://127.0.0.1:4010/pg
    point_stripe(stripe)                            # stripe.api_base -> .../stripe

SANDPAY_URL in the environment overrides the default http://127.0.0.1:4010.
"""

from __future__ import annotations

import os
from urllib.parse import urlsplit

DEFAULT_URL = "http://127.0.0.1:4010"

# Path appended to the SandPay URL, matching what each gateway's SDK expects as its base.
GATEWAY_BASES = {
    "razorpay": "",
    "phonepe": "/apis/pg-sandbox",
    "cashfree": "/pg",
    "payu": "",
    "paytm": "",
    "ccavenue": "",
    "easebuzz": "",
    "instamojo": "",
    "juspay": "/juspay",
    "pinelabs": "/api",
    "zaakpay": "",
    "billdesk": "",
    "airpay": "",
    "stripe": "/stripe",
    "paypal": "",
}


def base_url(url: str | None = None) -> str:
    """The SandPay origin (and path prefix, if any) without a trailing slash."""
    raw = url or os.environ.get("SANDPAY_URL") or DEFAULT_URL
    parts = urlsplit(raw)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise ValueError(f"SandPay URL must be http(s): {raw}")
    path = parts.path.rstrip("/")
    if path.endswith("/v1"):
        path = path[: -len("/v1")]
    return f"{parts.scheme}://{parts.netloc}{path}"


def sandpay_url(gateway: str, url: str | None = None) -> str:
    """The base URL to give `gateway`'s SDK or HTTP client."""
    if gateway not in GATEWAY_BASES:
        raise KeyError(f"unknown gateway {gateway!r}; expected one of {', '.join(GATEWAY_BASES)}")
    return base_url(url) + GATEWAY_BASES[gateway]


def sandpay_urls(url: str | None = None) -> dict[str, str]:
    """Every gateway's base URL."""
    return {gateway: sandpay_url(gateway, url) for gateway in GATEWAY_BASES}


def point_stripe(stripe_module, url: str | None = None):
    """Set stripe-python's api_base to SandPay. Use an sk_test_ key; live keys are refused."""
    stripe_module.api_base = sandpay_url("stripe", url)
    return stripe_module


def point_razorpay(client, url: str | None = None):
    """Point a razorpay-python Client at SandPay. The client adds /v1 to each path itself;
    Client(auth=..., base_url=base_url()) does the same at construction."""
    client.base_url = base_url(url)
    return client
