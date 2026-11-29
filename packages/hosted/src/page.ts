// The hosted payment page: one server-rendered HTML document per attempt. Every dynamic
// value is escaped; the only scripts are same-origin files, so the CSP needs no
// 'unsafe-inline'. The layout follows the familiar Indian checkout pattern: order summary
// on a navy panel, payment methods on the right, one blue pay button.
import { GATEWAY_LABELS, type GatewayId, type Order } from '@sandpay/core';
import { escapeHtml, formatInr, TEST_OUTCOMES } from '@sandpay/gateway-kit';
import { buildUpiIntent, qrSvg } from '@sandpay/upi';

export interface PayPageInput {
  gateway: GatewayId;
  order: Order;
  /** Shown on the navy panel. */
  merchantName: string;
  /** Where the form posts (the same path). */
  action: string;
  /** Gateway's own reference for the order (merchantOrderId, order_id, txnid...). */
  reference: string;
  /** Show the "Auto (simulator odds)" outcome. */
  simulator?: boolean;
  /** Error from a previous submit (bad VPA, ...). */
  error?: string | null;
}

export const PAYEE_VPA = 'merchant@sandpay';

const BANKS = [
  ['HDFC', 'HDFC Bank'],
  ['ICIC', 'ICICI Bank'],
  ['SBIN', 'State Bank of India'],
  ['UTIB', 'Axis Bank'],
  ['KKBK', 'Kotak Mahindra Bank'],
] as const;

const WALLETS = [
  ['paytm', 'Paytm Wallet'],
  ['phonepe', 'PhonePe Wallet'],
  ['amazonpay', 'Amazon Pay'],
  ['mobikwik', 'MobiKwik'],
] as const;

const option = ([value, label]: readonly [string, string]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;

function outcomesFieldset(simulator: boolean): string {
  const rows = TEST_OUTCOMES.filter((o) => o.id !== 'cancelled').map(
    (o, i) => `<label class="sp-outcome"><input type="radio" name="outcome" value="${escapeHtml(o.id)}"${i === 0 ? ' checked' : ''}><span><strong>${escapeHtml(o.label)}</strong><small>${escapeHtml(o.effect)}</small></span></label>`,
  );
  if (simulator) rows.push('<label class="sp-outcome"><input type="radio" name="outcome" value="auto"><span><strong>Auto (simulator odds)</strong><small>Draws success, pending or failure from the configured odds.</small></span></label>');
  return `<fieldset class="sp-outcomes"><legend>Test outcome</legend>${rows.join('')}</fieldset>`;
}

export function renderPayPage(input: PayPageInput): string {
  const { order, gateway } = input;
  const due = order.amount - order.amountPaid;
  const label = GATEWAY_LABELS[gateway];
  const intent = buildUpiIntent({ payeeVpa: PAYEE_VPA, payeeName: input.merchantName, amount: due, reference: input.reference, note: `${label} test payment` });
  const intentAttr = escapeHtml(intent);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pay ${escapeHtml(formatInr(due))} · ${escapeHtml(label)} · SandPay</title>
<link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"></head>
<body>
<div class="sp-test" role="note">TEST MODE · SandPay ${escapeHtml(label)} emulator · no real money moves</div>
<div class="sp-shell">
<aside class="sp-side">
<div class="sp-brand"><span class="sp-logo" aria-hidden="true">S</span>SandPay</div>
<span class="sp-chip"><span class="sp-dot sp-dot-${gateway}" aria-hidden="true"></span>${escapeHtml(label)} sandbox</span>
<div><p class="sp-label">Paying ${escapeHtml(input.merchantName)}</p><p class="sp-amount" data-testid="amount">${escapeHtml(formatInr(due))}</p></div>
<p class="sp-ref">Order ${escapeHtml(input.reference)}</p>
<p class="sp-side-foot">SandPay is an independent test tool. It is not affiliated with ${escapeHtml(label)}.</p>
</aside>
<main class="sp-main">
<h1>Choose a payment method</h1>
<p class="sp-muted">Pick what the customer does. Your app receives exactly what ${escapeHtml(label)} would send.</p>
${input.error ? `<p class="sp-muted" role="alert" data-testid="error">${escapeHtml(input.error)}</p>` : ''}
<form method="post" action="${escapeHtml(input.action)}" id="sp-form">
<input type="hidden" name="method" value="upi" id="sp-method">
<div class="sp-tabs" role="tablist" aria-label="Payment methods">
<button class="sp-tab" type="button" role="tab" id="tab-upi" aria-controls="panel-upi" aria-selected="true" data-method="upi">UPI</button>
<button class="sp-tab" type="button" role="tab" id="tab-card" aria-controls="panel-card" aria-selected="false" data-method="card" tabindex="-1">Card</button>
<button class="sp-tab" type="button" role="tab" id="tab-netbanking" aria-controls="panel-netbanking" aria-selected="false" data-method="netbanking" tabindex="-1">Netbanking</button>
<button class="sp-tab" type="button" role="tab" id="tab-wallet" aria-controls="panel-wallet" aria-selected="false" data-method="wallet" tabindex="-1">Wallet</button>
</div>
<section class="sp-panel" role="tabpanel" id="panel-upi" aria-labelledby="tab-upi">
<div class="sp-upi">
${qrSvg(intent, { label: `UPI QR code for ${formatInr(due)}` })}
<div>
<label class="sp-field"><span>UPI ID</span><input name="vpa" autocomplete="off" placeholder="success@sandpay" inputmode="email"></label>
<p class="sp-muted">Scan the QR, enter a UPI ID, or open an app. Magic IDs: success@sandpay, failure@sandpay, pending@sandpay.</p>
<div class="sp-apps"><a class="sp-app" href="${intentAttr}" data-testid="upi-intent">Open UPI app</a></div>
</div></div>
</section>
<section class="sp-panel" role="tabpanel" id="panel-card" aria-labelledby="tab-card" hidden>
<label class="sp-field"><span>Card number</span><input name="card_number" inputmode="numeric" autocomplete="off" placeholder="4111 1111 1111 1111"></label>
<p class="sp-muted">Test cards only. 4000 0000 0000 0002 always fails.</p>
</section>
<section class="sp-panel" role="tabpanel" id="panel-netbanking" aria-labelledby="tab-netbanking" hidden>
<label class="sp-field"><span>Bank</span><select name="bank">${BANKS.map(option).join('')}</select></label>
</section>
<section class="sp-panel" role="tabpanel" id="panel-wallet" aria-labelledby="tab-wallet" hidden>
<label class="sp-field"><span>Wallet</span><select name="wallet">${WALLETS.map(option).join('')}</select></label>
</section>
${outcomesFieldset(input.simulator ?? false)}
<button class="sp-pay" type="submit" data-testid="pay">Pay ${escapeHtml(formatInr(due))}</button>
<button class="sp-cancel" type="submit" name="outcome" value="cancelled" data-testid="cancel">Cancel payment</button>
</form>
<p class="sp-note">Fake money, real webhooks. Signed exactly like ${escapeHtml(label)} signs them.</p>
</main>
</div>
<script src="/_sandpay/pay/assets/pay.js"></script>
</body></html>`;
}

export type ResultKind = 'ok' | 'fail' | 'pending';

/** Shown when a gateway has no return URL to send the customer back to. */
export function renderResultPage(kind: ResultKind, title: string, detail: string): string {
  const icon = kind === 'ok' ? '✓' : kind === 'fail' ? '✕' : '…';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · SandPay</title>
<link rel="stylesheet" href="/_sandpay/pay/assets/pay.css"></head>
<body><div class="sp-test" role="note">TEST MODE · SandPay · no real money moves</div>
<main class="sp-card"><div class="sp-status sp-status-${kind}" aria-hidden="true">${icon}</div>
<h1>${escapeHtml(title)}</h1><p class="sp-muted" data-testid="result">${escapeHtml(detail)}</p></main></body></html>`;
}
