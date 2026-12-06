"""A FastAPI shop that takes test payments through PhonePe's Standard Checkout (v2).

Patterns worth copying:
  1. create the order on the server, never trust an amount from the browser;
  2. after the redirect, ask PhonePe for the order status: the redirect is a plain GET
     with no result in it, so it proves nothing;
  3. verify the webhook's Authorization header (SHA-256 of username:password) with
     hmac.compare_digest, then de-duplicate and treat COMPLETED as paid;
  4. cache the O-Bearer token until shortly before it expires.

With SANDPAY_URL set, everything talks to SandPay; unset, to PhonePe's UAT sandbox.
Run: SANDPAY_URL=http://127.0.0.1:4010 uvicorn phonepe:app --port 8000
"""
import hashlib
import hmac
import html
import itertools
import json
import os
import time

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

CLIENT_ID = os.environ.get("PHONEPE_CLIENT_ID", "SANDPAYTEST_CLIENT")
CLIENT_SECRET = os.environ.get("PHONEPE_CLIENT_SECRET", "sandpay_phonepe_secret")
CLIENT_VERSION = os.environ.get("PHONEPE_CLIENT_VERSION", "1")
CALLBACK_USER = os.environ.get("PHONEPE_CALLBACK_USER", "merchant")
CALLBACK_PASS = os.environ.get("PHONEPE_CALLBACK_PASS", "callback-pass")
SANDPAY_URL = os.environ.get("SANDPAY_URL")
API = f"{SANDPAY_URL}/apis/pg-sandbox" if SANDPAY_URL else "https://api-preprod.phonepe.com/apis/pg-sandbox"

app = FastAPI(title="SandPay PhonePe example")
# merchantOrderId -> {"status": "created" | "paid" | "failed", "events": [...]}
orders: dict[str, dict] = {}
seen_events: set[str] = set()
_token: dict = {}
_counter = itertools.count(1)


def phonepe(method: str, path: str, **kwargs) -> dict:
    if not _token or _token["expires_at"] - 60 <= time.time():
        response = httpx.post(
            f"{API}/v1/oauth/token",
            data={"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET, "client_version": CLIENT_VERSION, "grant_type": "client_credentials"},
        )
        response.raise_for_status()
        body = response.json()
        _token.update(value=body["access_token"], expires_at=body["expires_at"])
    response = httpx.request(method, f"{API}{path}", headers={"authorization": f"O-Bearer {_token['value']}"}, **kwargs)
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"PhonePe {path} failed: {response.text}")
    return response.json()


def record(merchant_order_id: str, state: str) -> dict:
    """Map PhonePe's order state onto the shop's. PENDING stays as it is until resolved."""
    order = orders[merchant_order_id]
    if order["status"] != "paid":
        if state == "COMPLETED":
            order["status"] = "paid"
        elif state == "FAILED":
            order["status"] = "failed"
    return order


def page(title: str, body: str) -> HTMLResponse:
    return HTMLResponse(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title></head><body>{body}</body></html>')


@app.get("/")
def index() -> HTMLResponse:
    return page("PhonePe demo shop", '<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with PhonePe</button></form>')


@app.post("/checkout")
def checkout(request: Request) -> RedirectResponse:
    merchant_order_id = f"py-{int(time.time() * 1000)}-{next(_counter)}"
    return_url = str(request.url_for("payment_return").include_query_params(order=merchant_order_id))
    payment = phonepe(
        "POST",
        "/checkout/v2/pay",
        json={"merchantOrderId": merchant_order_id, "amount": 49900, "paymentFlow": {"type": "PG_CHECKOUT", "merchantUrls": {"redirectUrl": return_url}}},
    )
    orders[merchant_order_id] = {"status": "created", "events": []}
    return RedirectResponse(payment["redirectUrl"], status_code=303)


@app.get("/return", name="payment_return")
def payment_return(order: str) -> HTMLResponse:
    if order not in orders:
        raise HTTPException(status_code=404, detail="Unknown order")
    status = phonepe("GET", f"/checkout/v2/order/{order}/status")
    state = record(order, status["state"])["status"]
    message = {"paid": "Payment received. Thank you!", "failed": "Payment failed. You have not been charged."}.get(state, "Payment pending. We will update you shortly.")
    return page(f"Order {order}", f'<p role="status">{message}</p>')


@app.post("/webhooks/phonepe")
async def webhook(request: Request) -> dict:
    expected = hashlib.sha256(f"{CALLBACK_USER}:{CALLBACK_PASS}".encode()).hexdigest()
    if not hmac.compare_digest(request.headers.get("authorization", ""), expected):
        raise HTTPException(status_code=401, detail="bad authorization")
    message = json.loads(await request.body())
    event, payload = message["event"], message["payload"]
    key = f"{event}:{payload.get('orderId') or payload.get('merchantOrderId')}:{payload.get('state')}"
    if key in seen_events:
        return {"ok": True, "duplicate": True}
    seen_events.add(key)
    if event.startswith("checkout.order.") and payload.get("merchantOrderId") in orders:
        orders[payload["merchantOrderId"]]["events"].append(event)
        record(payload["merchantOrderId"], payload["state"])
    return {"ok": True}


@app.get("/api/orders/{order_id}")
def get_order(order_id: str) -> dict:
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="unknown order")
    return orders[order_id]
