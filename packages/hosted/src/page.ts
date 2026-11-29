// The hosted payment page: one server-rendered HTML document per attempt. Every dynamic
// value is escaped; the only scripts are same-origin files, so the CSP needs no
// 'unsafe-inline'. The layout follows the familiar Indian checkout pattern: order summary
// on a navy panel, payment methods on the right, one blue pay button.
import { APP_PROVIDERS, BANK_TRANSFER_MODES, BANKS, CARD_NETWORKS, CARD_TYPES, CARDLESS_EMI_PROVIDERS, EMI_TENURES, GATEWAY_LABELS, METHOD_LABELS, PAYLATER_PROVIDERS, PAYMENT_METHODS, WALLETS, type GatewayId, type Order, type PaymentMethod } from '@sandpay/core';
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

const option = ([value, label]: readonly [string, string]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
const plain = (value: string | number) => option([String(value), String(value)]);
const select = (name: string, label: string, options: string) => `<label class="sp-field"><span>${escapeHtml(label)}</span><select name="${name}">${options}</select></label>`;
const cardFields = (prefix: string) =>
  `<label class="sp-field"><span>Card number</span><input name="${prefix}card_number" inputmode="numeric" autocomplete="off" placeholder="4111 1111 1111 1111"></label>
<div class="sp-row">${select(`${prefix}card_network`, 'Network', CARD_NETWORKS.map(plain).join(''))}${select(`${prefix}card_type`, 'Type', CARD_TYPES.map(plain).join(''))}</div>`;

/** The fields shown for each method. UPI is rendered separately (it has the QR). */
function methodFields(method: Exclude<PaymentMethod, 'upi'>): string {
  switch (method) {
    case 'card':
      return `${cardFields('')}<p class="sp-muted">Test cards only. 4000 0000 0000 0002 always fails.</p>`;
    case 'emi':
      return `${cardFields('emi_')}${select('emi_months', 'Tenure (months)', EMI_TENURES.map(plain).join(''))}`;
    case 'netbanking':
      return select('bank', 'Bank', BANKS.map(option).join(''));
    case 'wallet':
      return select('wallet', 'Wallet', WALLETS.map(option).join(''));
    case 'cardless_emi':
      return `${select('cardless_provider', 'Lender', CARDLESS_EMI_PROVIDERS.map(option).join(''))}${select('cardless_months', 'Tenure (months)', EMI_TENURES.map(plain).join(''))}`;
    case 'paylater':
      return select('paylater_provider', 'Pay Later provider', PAYLATER_PROVIDERS.map(option).join(''));
    case 'bank_transfer':
      return `${select('transfer_bank', 'Your bank', BANKS.map(option).join(''))}${select('transfer_mode', 'Mode', BANK_TRANSFER_MODES.map(plain).join(''))}<p class="sp-muted">Transfers to virtual account SANDPAY0001 · IFSC SNDP0000001.</p>`;
    case 'app':
      return select('app_provider', 'App', APP_PROVIDERS.map(option).join(''));
  }
}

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
${PAYMENT_METHODS.map((m, i) => `<button class="sp-tab" type="button" role="tab" id="tab-${m}" aria-controls="panel-${m}" aria-selected="${i === 0}" data-method="${m}"${i === 0 ? '' : ' tabindex="-1"'}>${escapeHtml(METHOD_LABELS[m])}</button>`).join('\n')}
</div>
<section class="sp-panel" role="tabpanel" id="panel-upi" aria-labelledby="tab-upi">
<div class="sp-upi">
${qrSvg(intent, { label: `UPI QR code for ${formatInr(due)}` })}
<div>
<label class="sp-field"><span>UPI ID</span><input name="vpa" autocomplete="off" placeholder="success@sandpay" inputmode="email"></label>
<fieldset class="sp-flows"><legend class="sp-muted">How the customer pays</legend>
<label><input type="radio" name="upi_flow" value="intent" checked> App intent</label>
<label><input type="radio" name="upi_flow" value="collect"> Collect request</label>
<label><input type="radio" name="upi_flow" value="qr"> Scan QR</label></fieldset>
<p class="sp-muted">Magic IDs: success@sandpay, failure@sandpay, pending@sandpay.</p>
<div class="sp-apps"><a class="sp-app" href="${intentAttr}" data-testid="upi-intent">Open UPI app</a></div>
</div></div>
</section>
${PAYMENT_METHODS.filter((m): m is Exclude<PaymentMethod, 'upi'> => m !== 'upi')
  .map((m) => `<section class="sp-panel" role="tabpanel" id="panel-${m}" aria-labelledby="tab-${m}" hidden>\n${methodFields(m)}\n</section>`)
  .join('\n')}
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
