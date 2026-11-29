// PayU's own error page for bad _payment posts (wrong hash, missing fields, bad key).
import { escapeHtml } from '@sandpay/gateway-kit';

export function errorPage(reason: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Error · PayU sandbox · SandPay</title>
<link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"></head>
<body><div class="sp-test" role="note">TEST MODE · SandPay PayU emulator · no real money moves</div>
<main class="sp-card"><div class="sp-status sp-status-fail" aria-hidden="true">!</div>
<h1>Sorry, some problem occurred.</h1>
<p class="sp-muted" data-testid="error">Error Reason: ${escapeHtml(reason)}</p></main></body></html>`;
}
