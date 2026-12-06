"""A FastAPI shop that takes test payments through PayU's hosted checkout (_payment).

Patterns worth copying:
  1. the server sets the amount and signs the request: sha512(key|txnid|amount|productinfo|
     firstname|email|udf1..udf5||||||SALT); the browser only auto-posts the signed form;
  2. the customer comes back as a POST to surl or furl with a reverse hash. Check that hash
     with hmac.compare_digest, and that the amount is the exact string you sent ("499.00");
  3. confirm with the verify_payment API before shipping anything;
  4. webhooks carry the same fields and reverse hash, so they are verified the same way.

Form posts are parsed from the raw body with urllib, so no extra dependency is needed.
With SANDPAY_URL set, everything talks to SandPay; unset, to PayU's test environment.
Run: SANDPAY_URL=http://127.0.0.1:4010 uvicorn payu:app --port 8000
"""
import hashlib
import hmac
import html
import itertools
import os
import time
from urllib.parse import parse_qsl

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse

KEY = os.environ.get("PAYU_KEY", "sp_test_key")
SALT = os.environ.get("PAYU_SALT", "sp_test_salt")
SANDPAY_URL = os.environ.get("SANDPAY_URL")
PAYMENT_URL = f"{SANDPAY_URL}/_payment" if SANDPAY_URL else "https://test.payu.in/_payment"
VERIFY_URL = f"{SANDPAY_URL}/merchant/postservice.php?form=2" if SANDPAY_URL else "https://test.info.payu.in/merchant/postservice.php?form=2"
AMOUNT = "499.00"

app = FastAPI(title="SandPay PayU example")
# txnid -> {"status": "created" | "paid" | "failed", "events": [...]}
orders: dict[str, dict] = {}
seen_events: set[str] = set()
_counter = itertools.count(1)


def sha512(text: str) -> str:
    return hashlib.sha512(text.encode()).hexdigest()


def udfs(f: dict) -> list[str]:
    return [f.get(f"udf{i}", "") for i in range(1, 6)]


def request_hash(f: dict) -> str:
    return sha512("|".join([f["key"], f["txnid"], f["amount"], f["productinfo"], f["firstname"], f["email"], *udfs(f), "", "", "", "", "", SALT]))


def response_hash(f: dict) -> str:
    return sha512("|".join([SALT, f.get("status", ""), "", "", "", "", "", *reversed(udfs(f)), f.get("email", ""), f.get("firstname", ""), f.get("productinfo", ""), f.get("amount", ""), f.get("txnid", ""), f.get("key", "")]))


def verified(fields: dict) -> bool:
    """A result is ours only if the reverse hash matches and it is for the amount we asked."""
    return fields.get("key") == KEY and fields.get("amount") == AMOUNT and hmac.compare_digest(fields.get("hash", "").lower(), response_hash(fields))


def verify_payment(txnid: str) -> dict | None:
    command = "verify_payment"
    response = httpx.post(VERIFY_URL, data={"key": KEY, "command": command, "var1": txnid, "hash": sha512(f"{KEY}|{command}|{txnid}|{SALT}")})
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"PayU verify_payment failed: HTTP {response.status_code}")
    return (response.json().get("transaction_details") or {}).get(txnid)


def record(txnid: str, status: str | None) -> dict:
    order = orders[txnid]
    if order["status"] != "paid":
        if status == "success":
            order["status"] = "paid"
        elif status == "failure":
            order["status"] = "failed"
    return order


async def form(request: Request) -> dict:
    return dict(parse_qsl((await request.body()).decode(), keep_blank_values=True))


def page(title: str, body: str, status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title></head><body>{body}</body></html>', status_code=status_code)


@app.get("/")
def index() -> HTMLResponse:
    return page("PayU demo shop", '<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with PayU</button></form>')


@app.post("/checkout")
def checkout(request: Request) -> HTMLResponse:
    txnid = f"py{int(time.time() * 1000)}{next(_counter)}"
    back = str(request.url_for("payu_return"))
    fields = {"key": KEY, "txnid": txnid, "amount": AMOUNT, "productinfo": "Test T-shirt", "firstname": "Asha", "email": "asha@example.com", "phone": "9999999999", "surl": back, "furl": back}
    orders[txnid] = {"status": "created", "events": []}
    inputs = "".join(f'<input type="hidden" name="{html.escape(k)}" value="{html.escape(v)}">' for k, v in {**fields, "hash": request_hash(fields)}.items())
    return page("Redirecting to PayU", f'<form id="payu" method="post" action="{html.escape(PAYMENT_URL)}">{inputs}<button>Continue to PayU</button></form><script>document.getElementById("payu").submit()</script>')


@app.post("/payu/return", name="payu_return")
async def payu_return(request: Request) -> HTMLResponse:
    fields = await form(request)
    if fields.get("txnid") not in orders or not verified(fields):
        return page("Payment", '<p role="status">We could not verify this payment.</p>', status_code=400)
    confirmed = verify_payment(fields["txnid"]) or {}
    state = record(fields["txnid"], confirmed.get("status"))["status"]
    message = {"paid": "Payment received. Thank you!", "failed": "Payment failed. You have not been charged."}.get(state, "Payment pending. We will update you shortly.")
    return page(f"Order {fields['txnid']}", f'<p role="status">{message}</p>')


@app.post("/webhooks/payu")
async def webhook(request: Request) -> dict:
    fields = await form(request)
    if not verified(fields):
        raise HTTPException(status_code=401, detail="bad hash")
    key = f"{fields.get('mihpayid')}:{fields.get('status')}"
    if key in seen_events:
        return {"ok": True, "duplicate": True}
    seen_events.add(key)
    if fields.get("txnid") in orders:
        orders[fields["txnid"]]["events"].append(fields["status"])
        record(fields["txnid"], fields["status"])
    return {"ok": True}


@app.get("/api/orders/{order_id}")
def get_order(order_id: str) -> dict:
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="unknown order")
    return orders[order_id]
