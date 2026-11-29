// Small HTML helpers for hosted pages and browser redirects. Pages are rendered on the
// server with every dynamic value escaped; no user input reaches a script context.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** CSP for hosted pages: same-origin scripts and styles only, no framing, forms only to http(s). */
export const HOSTED_PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self' http: https:; base-uri 'none'; frame-ancestors 'none'";

/** Only http(s) URLs may be used as redirect or form targets (no javascript:, data: ...). */
export function isSafeRedirectUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * A page that POSTs fields to the merchant's URL, the way PayU (surl/furl) and Paytm
 * (callbackUrl) return the customer. The submit runs from a same-origin script (CSP-safe);
 * a button is the fallback when scripts are off.
 */
export function autoPostPage(action: string, fields: Record<string, string>, title = 'Returning to the merchant'): string {
  if (!isSafeRedirectUrl(action)) throw new Error('redirect URL must be http(s)');
  const inputs = Object.entries(fields)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · SandPay</title>
<link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"></head>
<body class="sp-redirect"><main class="sp-card">
<p class="sp-muted">${escapeHtml(title)}…</p>
<form id="sp-return" method="post" action="${escapeHtml(action)}">
${inputs}
<button class="sp-pay" type="submit">Continue</button>
</form></main>
<script src="/_sandpay/pay/assets/autopost.js"></script>
</body></html>`;
}

/** The script behind autoPostPage, served from /_sandpay/pay/assets/autopost.js. */
export const AUTOPOST_SCRIPT = "document.getElementById('sp-return')?.submit();\n";
