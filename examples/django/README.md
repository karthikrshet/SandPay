# Django example

A one-file Django shop (`shop.py`) that takes test payments through SandPay. The
official Python SDK takes `base_url`, so switching to SandPay is one argument.

```bash
pip install -r requirements.txt
pnpm -w sandpay --webhook http://127.0.0.1:8000/webhooks                  # terminal 1
SANDPAY_URL=http://127.0.0.1:4010 python shop.py runserver 8000         # terminal 2
```

Tests need SandPay on 127.0.0.1:4010 delivering webhooks to port 8012:

```bash
pip install -r requirements-dev.txt
pnpm -w sandpay --webhook http://127.0.0.1:8012/webhooks &
pytest
```
