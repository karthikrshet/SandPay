"""A FastAPI shop that takes test payments through Paytm's payment page (Initiate
Transaction + showPaymentPage).

Patterns worth copying:
  1. the server sets the amount and signs initiateTransaction with the merchant key;
  2. the customer comes back as a POST to callbackUrl. Verify CHECKSUMHASH with Paytm's
     official paytmchecksum library, then check the amount is the one you asked for;
  3. confirm with the signed order status API before shipping: TXN_SUCCESS is paid,
     PENDING stays open, TXN_FAILURE failed;
  4. webhooks carry the same signed fields and are verified the same way.

Form posts are parsed from the raw body with urllib, so no extra dependency is needed.
With SANDPAY_URL set, everything talks to SandPay; unset, to Paytm's staging gateway.
Run: SANDPAY_URL=http://127.0.0.1:4010 uvicorn paytm:app --port 8000
"""
import html
import itertools
import json
import os
import time
from urllib.parse import parse_qsl, quote

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from paytmchecksum import PaytmChecksum

MID = os.environ.get("PAYTM_MID", "SANDPAYTEST0000001")
MERCHANT_KEY = os.environ.get("PAYTM_MERCHANT_KEY", "SandPayPaytmKey1")
WEBSITE = os.environ.get("PAYTM_WEBSITE", "WEBSTAGING")
SANDPAY_URL = os.environ.get("SANDPAY_URL")
BASE = SANDPAY_URL or "https://securegw-stage.paytm.in"
AMOUNT = "499.00"

app = FastAPI(title="SandPay Paytm example")
# orderId -> {"status": "created" | "paid" | "failed", "events": [...]}
orders: dict[str, dict] = {}
seen_events: set[str] = set()
_counter = itertools.count(1)


def signed(path: str, body: dict) -> dict:
    # Sign the exact compact JSON that is sent: json.dumps' default spacing would make the
    # signed text differ from the body Paytm checks it against.
    payload = json.dumps(body, separators=(",", ":"))
    signature = PaytmChecksum.generateSignature(payload, MERCHANT_KEY)
    response = httpx.post(f"{BASE}{path}", content=f'{{"body":{payload},"head":{{"signature":{json.dumps(signature)}}}}}', headers={"content-type": "application/json"})
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"Paytm {path} failed: HTTP {response.status_code}")
    return response.json()["body"]


def verified(params: dict) -> bool:
    """CHECKSUMHASH must match the other params, and they must be for this amount."""
    checksum = params.get("CHECKSUMHASH")
    rest = {k: v for k, v in params.items() if k != "CHECKSUMHASH"}
    if not checksum or rest.get("MID") != MID or rest.get("TXNAMOUNT") != AMOUNT:
        return False
    try:
        return PaytmChecksum.verifySignature(rest, MERCHANT_KEY, checksum)
    except ValueError:  # not even valid base64 / AES input
        return False


def record(order_id: str, status: str | None) -> dict:
    order = orders[order_id]
    if order["status"] != "paid":
        if status == "TXN_SUCCESS":
            order["status"] = "paid"
        elif status == "TXN_FAILURE":
            order["status"] = "failed"
    return order


async def form(request: Request) -> dict:
    return dict(parse_qsl((await request.body()).decode(), keep_blank_values=True))


def page(title: str, body: str, status_code: int = 200) -> HTMLResponse:
    return HTMLResponse(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title></head><body>{body}</body></html>', status_code=status_code)


@app.get("/")
def index() -> HTMLResponse:
    return page("Paytm demo shop", '<h1>Demo shop</h1><p>Test T-shirt — ₹499.00</p><form method="post" action="/checkout"><button>Pay with Paytm</button></form>')


@app.post("/checkout")
def checkout(request: Request) -> HTMLResponse:
    order_id = f"py{int(time.time() * 1000)}{next(_counter)}"
    result = signed(
        f"/theia/api/v1/initiateTransaction?mid={quote(MID)}&orderId={quote(order_id)}",
        {
            "requestType": "Payment",
            "mid": MID,
            "websiteName": WEBSITE,
            "orderId": order_id,
            "callbackUrl": str(request.url_for("paytm_callback")),
            "txnAmount": {"value": AMOUNT, "currency": "INR"},
            "userInfo": {"custId": "demo_customer"},
        },
    )
    if not result.get("txnToken"):
        raise HTTPException(status_code=502, detail=f"initiateTransaction failed: {result.get('resultInfo', {}).get('resultMsg')}")
    orders[order_id] = {"status": "created", "events": []}
    action = f"{BASE}/theia/api/v1/showPaymentPage?mid={quote(MID)}&orderId={quote(order_id)}"
    inputs = "".join(f'<input type="hidden" name="{k}" value="{html.escape(v)}">' for k, v in {"mid": MID, "orderId": order_id, "txnToken": result["txnToken"]}.items())
    return page("Redirecting to Paytm", f'<form id="paytm" method="post" action="{html.escape(action)}">{inputs}<button>Continue to Paytm</button></form><script>document.getElementById("paytm").submit()</script>')


@app.post("/paytm/callback", name="paytm_callback")
async def paytm_callback(request: Request) -> HTMLResponse:
    params = await form(request)
    if params.get("ORDERID") not in orders or not verified(params):
        return page("Payment", '<p role="status">We could not verify this payment.</p>', status_code=400)
    status = signed("/v3/order/status", {"mid": MID, "orderId": params["ORDERID"]})
    state = record(params["ORDERID"], (status.get("resultInfo") or {}).get("resultStatus"))["status"]
    message = {"paid": "Payment received. Thank you!", "failed": "Payment failed. You have not been charged."}.get(state, "Payment pending. We will update you shortly.")
    return page(f"Order {params['ORDERID']}", f'<p role="status">{message}</p>')


@app.post("/webhooks/paytm")
async def webhook(request: Request) -> dict:
    params = await form(request)
    if not verified(params):
        raise HTTPException(status_code=401, detail="bad checksum")
    key = f"{params.get('TXNID')}:{params.get('STATUS')}"
    if key in seen_events:
        return {"ok": True, "duplicate": True}
    seen_events.add(key)
    if params.get("ORDERID") in orders:
        orders[params["ORDERID"]]["events"].append(params["STATUS"])
        record(params["ORDERID"], params["STATUS"])
    return {"ok": True}


@app.get("/api/orders/{order_id}")
def get_order(order_id: str) -> dict:
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="unknown order")
    return orders[order_id]
