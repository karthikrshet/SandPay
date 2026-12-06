"""The PayU shop end to end against a real SandPay (SANDPAY_URL, default 127.0.0.1:4010).

Each auto-posting form is submitted the way the browser's script would. Webhook
verification is checked with signed payloads, so these tests need no webhook target.
"""
import hashlib
import html
import os
import re
import threading
import time
from urllib.parse import urljoin

import httpx
import pytest
import uvicorn

os.environ.setdefault("SANDPAY_URL", "http://127.0.0.1:4010")
APP_URL = "http://127.0.0.1:8014"

from payu import app  # noqa: E402  (imported after SANDPAY_URL is set)


@pytest.fixture(scope="module", autouse=True)
def server():
    instance = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8014, log_level="warning"))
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
    """Checkout, post the signed form to PayU and pay; returns where the result would go."""
    action, fields = parse_form(httpx.post(f"{APP_URL}/checkout").text)
    accepted = httpx.post(action, data=fields)
    assert accepted.status_code == 303
    back_action, back_fields = parse_form(httpx.post(urljoin(action, accepted.headers["location"]), data={"method": "upi", "outcome": outcome}).text)
    assert back_action == f"{APP_URL}/payu/return"
    return fields["txnid"], back_action, back_fields


def buy(outcome: str) -> tuple[str, str]:
    txnid, action, fields = to_shop(outcome)
    return txnid, httpx.post(action, data=fields).text


def status(order_id: str) -> dict:
    return httpx.get(f"{APP_URL}/api/orders/{order_id}").json()


def test_verifies_the_reverse_hash_and_confirms_with_verify_payment():
    txnid, page = buy("success")
    assert "Payment received" in page
    assert status(txnid)["status"] == "paid"


def test_reports_a_failed_payment():
    txnid, page = buy("insufficient_funds")
    assert "Payment failed" in page
    assert status(txnid)["status"] == "failed"


def test_refuses_a_result_edited_after_signing():
    txnid, action, fields = to_shop("insufficient_funds")
    assert httpx.post(action, data={**fields, "status": "success"}).status_code == 400
    assert status(txnid)["status"] != "paid"


def reverse_hash(f: dict) -> str:
    parts = ["sp_test_salt", f["status"], "", "", "", "", "", "", "", "", "", "", f["email"], f["firstname"], f["productinfo"], f["amount"], f["txnid"], f["key"]]
    return hashlib.sha512("|".join(parts).encode()).hexdigest()


def test_accepts_a_correctly_hashed_webhook_once():
    txnid, _, _ = to_shop("pending")
    fields = {"key": "sp_test_key", "txnid": txnid, "amount": "499.00", "productinfo": "Test T-shirt", "firstname": "Asha", "email": "asha@example.com", "status": "success", "mihpayid": "403993715500000001"}
    for _ in range(2):
        assert httpx.post(f"{APP_URL}/webhooks/payu", data={**fields, "hash": reverse_hash(fields)}).status_code == 200
    assert status(txnid) == {"status": "paid", "events": ["success"]}


def test_rejects_a_webhook_with_a_forged_hash():
    fields = {"key": "sp_test_key", "txnid": "x", "amount": "499.00", "status": "success", "hash": "0" * 128}
    assert httpx.post(f"{APP_URL}/webhooks/payu", data=fields).status_code == 401
