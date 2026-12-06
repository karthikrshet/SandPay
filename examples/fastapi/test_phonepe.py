"""The PhonePe shop end to end against a real SandPay (SANDPAY_URL, default 127.0.0.1:4010).

Posting the hosted page's form stands in for the customer choosing an outcome. Webhook
verification is checked with signed payloads, so these tests need no webhook target.
"""
import hashlib
import os
import threading
import time
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import uvicorn

os.environ.setdefault("SANDPAY_URL", "http://127.0.0.1:4010")
APP_URL = "http://127.0.0.1:8012"

from phonepe import app  # noqa: E402  (imported after SANDPAY_URL is set)


@pytest.fixture(scope="module", autouse=True)
def server():
    instance = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8012, log_level="warning"))
    thread = threading.Thread(target=instance.run, daemon=True)
    thread.start()
    for _ in range(50):
        if instance.started:
            break
        time.sleep(0.1)
    yield
    instance.should_exit = True
    thread.join(timeout=5)


def buy(outcome: str) -> tuple[str, str]:
    """Checkout, pay on the hosted page, and follow the redirect back to the shop."""
    checkout = httpx.post(f"{APP_URL}/checkout")
    assert checkout.status_code == 303
    paid = httpx.post(checkout.headers["location"], data={"method": "upi", "outcome": outcome})
    back = paid.headers["location"]
    assert back.startswith(f"{APP_URL}/return?")
    order_id = parse_qs(urlsplit(back).query)["order"][0]
    return order_id, httpx.get(back).text


def status(order_id: str) -> dict:
    return httpx.get(f"{APP_URL}/api/orders/{order_id}").json()


def test_confirms_a_successful_payment_with_the_status_api():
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


def test_accepts_a_correctly_authorized_webhook_once():
    order_id, _ = buy("pending")
    authorization = hashlib.sha256(b"merchant:callback-pass").hexdigest()
    event = {"event": "checkout.order.completed", "payload": {"merchantOrderId": order_id, "orderId": "OMO1", "state": "COMPLETED"}}
    for _ in range(2):
        assert httpx.post(f"{APP_URL}/webhooks/phonepe", json=event, headers={"authorization": authorization}).status_code == 200
    assert status(order_id) == {"status": "paid", "events": ["checkout.order.completed"]}


def test_rejects_a_webhook_without_the_right_authorization():
    event = {"event": "checkout.order.completed", "payload": {"merchantOrderId": "x", "state": "COMPLETED"}}
    assert httpx.post(f"{APP_URL}/webhooks/phonepe", json=event, headers={"authorization": "forged"}).status_code == 401
