"""The Paytm shop end to end against a real SandPay (SANDPAY_URL, default 127.0.0.1:4010).

Each auto-posting form is submitted the way the browser's script would. Webhook
verification is checked with signed payloads, so these tests need no webhook target.
"""
import html
import os
import re
import threading
import time
from urllib.parse import urljoin

import httpx
import pytest
import uvicorn
from paytmchecksum import PaytmChecksum

os.environ.setdefault("SANDPAY_URL", "http://127.0.0.1:4010")
APP_URL = "http://127.0.0.1:8015"

from paytm import app  # noqa: E402  (imported after SANDPAY_URL is set)


@pytest.fixture(scope="module", autouse=True)
def server():
    instance = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8015, log_level="warning"))
    thread = threading.Thread(target=instance.run, daemon=True)
    thread.start()
    for _ in range(50):
        if instance.started:
            break
        time.sleep(0.1)
    yield
    instance.should_exit = True
    thread.join(timeout=5)


def parse_form(page: str) -> tuple[str, dict]:
    """The action and hidden fields of the first form in a page."""
    action = html.unescape(re.search(r'<form[^>]*action="([^"]*)"', page).group(1))
    fields = {html.unescape(k): html.unescape(v) for k, v in re.findall(r'<input type="hidden" name="([^"]*)" value="([^"]*)">', page)}
    return action, fields


def to_shop(outcome: str) -> tuple[str, str, dict]:
    """Checkout, post the token to showPaymentPage and pay; returns where the result would go."""
    action, fields = parse_form(httpx.post(f"{APP_URL}/checkout").text)
    accepted = httpx.post(action, data=fields)
    assert accepted.status_code == 303
    back_action, back_fields = parse_form(httpx.post(urljoin(action, accepted.headers["location"]), data={"method": "upi", "outcome": outcome}).text)
    assert back_action == f"{APP_URL}/paytm/callback"
    return fields["orderId"], back_action, back_fields


def buy(outcome: str) -> tuple[str, str]:
    order_id, action, fields = to_shop(outcome)
    return order_id, httpx.post(action, data=fields).text


def status(order_id: str) -> dict:
    return httpx.get(f"{APP_URL}/api/orders/{order_id}").json()


def test_verifies_the_checksum_and_confirms_with_the_status_api():
    order_id, page = buy("success")
    assert "Payment received" in page
    assert status(order_id)["status"] == "paid"


def test_reports_a_failed_payment():
    order_id, page = buy("insufficient_funds")
    assert "Payment failed" in page
    assert status(order_id)["status"] == "failed"


def test_leaves_a_pending_payment_open():
    order_id, page = buy("pending")
    assert "Payment pending" in page
    assert status(order_id)["status"] == "created"


def test_refuses_a_callback_edited_after_signing():
    order_id, action, fields = to_shop("insufficient_funds")
    assert httpx.post(action, data={**fields, "STATUS": "TXN_SUCCESS"}).status_code == 400
    assert status(order_id)["status"] != "paid"


def test_accepts_a_correctly_signed_webhook_once():
    order_id, _, _ = to_shop("pending")
    params = {"MID": "SANDPAYTEST0000001", "ORDERID": order_id, "TXNAMOUNT": "499.00", "STATUS": "TXN_SUCCESS", "TXNID": "20261206111212800110168000000001"}
    params["CHECKSUMHASH"] = PaytmChecksum.generateSignature(params, "SandPayPaytmKey1")
    for _ in range(2):
        assert httpx.post(f"{APP_URL}/webhooks/paytm", data=params).status_code == 200
    assert status(order_id) == {"status": "paid", "events": ["TXN_SUCCESS"]}


def test_rejects_a_webhook_with_a_forged_checksum():
    params = {"MID": "SANDPAYTEST0000001", "ORDERID": "x", "TXNAMOUNT": "499.00", "STATUS": "TXN_SUCCESS", "TXNID": "1", "CHECKSUMHASH": "forged"}
    assert httpx.post(f"{APP_URL}/webhooks/paytm", data=params).status_code == 401
