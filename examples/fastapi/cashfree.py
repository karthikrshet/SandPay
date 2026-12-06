"""A FastAPI shop that takes test payments through Cashfree Payment Gateway (API 2023-08-01).

Patterns worth copying:
  1. create the order on the server; Cashfree takes rupees, so send 499 from the server;
  2. after the return to order_meta.return_url, fetch the order and its payments: the
     return URL carries only the order id, and an ACTIVE order may hold a failed attempt;
  3. verify the webhook: base64 HMAC-SHA256 of timestamp + raw body with the secret key,
     compared with hmac.compare_digest, then de-duplicate.

With SANDPAY_URL set, everything talks to SandPay; unset, to Cashfree's sandbox, where the
payment page opens through the Cashfree JS SDK.
Run: SANDPAY_URL=http://127.0.0.1:4010 uvicorn cashfree:app --port 8000
"""
import base64
import hashlib
import hmac
import html
import itertools
import json
import os
import time
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

CLIENT_ID = os.environ.get("CASHFREE_CLIENT_ID", "TEST_SANDPAY_APP_ID")
CLIENT_SECRET = os.environ.get("CASHFREE_CLIENT_SECRET", "cfsk_ma_test_sandpay_secret")
SANDPAY_URL = os.environ.get("SANDPAY_URL")
API = f"{SANDPAY_URL}/pg" if SANDPAY_URL else "https://sandbox.cashfree.com/pg"
HEADERS = {"x-client-id": CLIENT_ID, "x-client-secret": CLIENT_SECRET, "x-api-version": "2023-08-01"}

app = FastAPI(title="SandPay Cashfree example")
# order_id -> {"status": "created" | "paid" | "failed", "events": [...]}
orders: dict[str, dict] = {}
seen_events: set[str] = set()
_counter = itertools.count(1)


def cashfree(method: str, path: str, **kwargs):
    response = httpx.request(method, f"{API}{path}", headers=HEADERS, **kwargs)
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"Cashfree {path} failed: {response.text}")
    return response.json()


def refresh(order_id: str) -> dict:
    """PAID is final. Otherwise the newest attempt decides: FAILED or USER_DROPPED fails it."""
    order = orders[order_id]
    if order["status"] == "paid":
        return order
    state = cashfree("GET", f"/orders/{quote(order_id)}")["order_status"]
    if state == "PAID":
        order["status"] = "paid"
        return order
    attempts = sorted(cashfree("GET", f"/orders/{quote(order_id)}/payments"), key=lambda p: str(p.get("payment_time") or ""), reverse=True)
    latest = attempts[0]["payment_status"] if attempts else None
    if state in ("EXPIRED", "TERMINATED") or latest in ("FAILED", "USER_DROPPED", "CANCELLED"):
        order["status"] = "failed"
    return order


def page(title: str, body: str) -> HTMLResponse:
    return HTMLResponse(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title></head><body>{body}</body></html>')


@app.get("/")
def index() -> HTMLResponse:
    return page("Cashfree demo shop", '<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with Cashfree</button></form>')


@app.post("/checkout")
def checkout(request: Request):
    order_id = f"py-{int(time.time() * 1000)}-{next(_counter)}"
    # Cashfree replaces {order_id} itself, so it must not be URL-encoded here.
    return_url = f"{request.url_for('payment_return')}?order_id={{order_id}}"
    created = cashfree(
        "POST",
        "/orders",
        json={
            "order_id": order_id,
            "order_amount": 499,
            "order_currency": "INR",
            "customer_details": {"customer_id": "demo_customer", "customer_phone": "9999999999"},
            "order_meta": {"return_url": return_url},
        },
    )
    orders[order_id] = {"status": "created", "events": []}
    session = created["payment_session_id"]
    if SANDPAY_URL:
        # SandPay serves the payment page for a session directly.
        return RedirectResponse(f"{SANDPAY_URL}/_sandpay/pay/cashfree/{quote(session)}", status_code=303)
    return page(
        "Redirecting to Cashfree",
        f'<script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>'
        f"<script>Cashfree({{ mode: 'sandbox' }}).checkout({{ paymentSessionId: {json.dumps(session)}, redirectTarget: '_self' }});</script>",
    )


@app.get("/return", name="payment_return")
def payment_return(order_id: str) -> HTMLResponse:
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="Unknown order")
    state = refresh(order_id)["status"]
    message = {"paid": "Payment received. Thank you!", "failed": "Payment failed. You have not been charged."}.get(state, "Payment pending. We will update you shortly.")
    return page(f"Order {order_id}", f'<p role="status">{message}</p>')


@app.post("/webhooks/cashfree")
async def webhook(request: Request) -> dict:
    raw = await request.body()
    timestamp = request.headers.get("x-webhook-timestamp", "")
    expected = base64.b64encode(hmac.new(CLIENT_SECRET.encode(), timestamp.encode() + raw, hashlib.sha256).digest()).decode()
    if not hmac.compare_digest(request.headers.get("x-webhook-signature", ""), expected):
        raise HTTPException(status_code=401, detail="bad signature")
    message = json.loads(raw)
    kind, data = message["type"], message["data"]
    key = f"{kind}:{(data.get('payment') or {}).get('cf_payment_id') or (data.get('refund') or {}).get('cf_refund_id')}"
    if key in seen_events:
        return {"ok": True, "duplicate": True}
    seen_events.add(key)
    order = orders.get((data.get("order") or {}).get("order_id"))
    if order:
        order["events"].append(kind)
        if kind == "PAYMENT_SUCCESS_WEBHOOK":
            order["status"] = "paid"
        elif kind in ("PAYMENT_FAILED_WEBHOOK", "PAYMENT_USER_DROPPED_WEBHOOK") and order["status"] != "paid":
            order["status"] = "failed"
    return {"ok": True}


@app.get("/api/orders/{order_id}")
def get_order(order_id: str) -> dict:
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="unknown order")
    return orders[order_id]
