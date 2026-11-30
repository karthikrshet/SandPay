// What `sandpay start` prints. Colours only on a TTY and never with NO_COLOR.
import type { SandPayConfig } from '@sandpay/server';

export interface Style {
  bold(s: string): string;
  dim(s: string): string;
  blue(s: string): string;
  amber(s: string): string;
  red(s: string): string;
}

export function createStyle(enabled: boolean): Style {
  const wrap = (open: number, close: number) => (s: string) => (enabled ? `\u001b[${open}m${s}\u001b[${close}m` : s);
  return { bold: wrap(1, 22), dim: wrap(2, 22), blue: wrap(34, 39), amber: wrap(33, 39), red: wrap(31, 39) };
}

const DEMO_SECRET = 'sandpay_demo_secret';

export function banner(input: { version: string; url: string; dashboardUrl: string; config: SandPayConfig; generatedPassword?: string | null }, style: Style): string {
  const { url, config } = input;
  const row = (label: string, value: string) => `  ${style.dim(label.padEnd(10))} ${value}`;
  const lines = [
    '',
    `${style.amber('●')} ${style.bold(`SandPay ${input.version}`)} ${style.dim('— test mode, no real money moves')}`,
    '',
    row('Dashboard', style.blue(input.dashboardUrl)),
    '',
  ];
  // One line per gateway: where its SDK should point.
  const gateways: Record<string, [string, string]> = {
    razorpay: ['Razorpay', `${url}/v1  ${style.dim('checkout.js:')} ${url}/v1/checkout.js`],
    phonepe: ['PhonePe', `${url}/apis/pg-sandbox  ${style.dim('client SANDPAYTEST_CLIENT')}`],
    cashfree: ['Cashfree', `${url}/pg  ${style.dim('app TEST_SANDPAY_APP_ID')}`],
    payu: ['PayU', `${url}/_payment  ${style.dim('key sp_test_key')}`],
    paytm: ['Paytm', `${url}/theia/api/v1  ${style.dim('MID SANDPAYTEST0000001')}`],
    ccavenue: ['CCAvenue', `${url}/transaction/transaction.do  ${style.dim('access code AVSP00SANDPAYTEST')}`],
    easebuzz: ['Easebuzz', `${url}/payment/initiateLink  ${style.dim('key SANDPAYTESTKEY')}`],
    instamojo: ['Instamojo', `${url}/v2  ${style.dim('client test_sandpay_client')}`],
    juspay: ['Juspay', `${url}/juspay  ${style.dim('merchant sandpay_test')}`],
    pinelabs: ['Pine Labs', `${url}/api  ${style.dim('client sandpay-test-client')}`],
    zaakpay: ['Zaakpay', `${url}/api/paymentTransact/V8  ${style.dim('merchant sandpaytestmerchant…')}`],
    billdesk: ['BillDesk', `${url}/payments/ve1_2  ${style.dim('mercid SANDPAYUAT')}`],
    airpay: ['Airpay', `${url}/pay/index.php  ${style.dim('mercid SANDPAYTEST')}`],
    stripe: ['Stripe', `${url}/stripe/v1  ${style.dim('or /v1 with sk_test_sandpay_demo_key')}`],
    paypal: ['PayPal', `${url}/v2/checkout/orders  ${style.dim('client SandPaySandboxClientId')}`],
  };
  for (const id of config.gateways ?? ['razorpay']) {
    const [label, value] = gateways[id] ?? [id, url];
    lines.push(row(label, style.blue(value)));
  }
  lines.push('');
  for (const key of config.keys) {
    // The shipped demo secret is public; anything else the user configured is masked.
    lines.push(row('Key', `${key.keyId}  ${style.dim('secret')} ${key.keySecret === DEMO_SECRET ? key.keySecret : '••••••••'}`));
  }
  if (config.webhooks.length === 0) lines.push(row('Webhooks', style.dim('none — add with --webhook http://127.0.0.1:3000/webhooks')));
  for (const hook of config.webhooks) lines.push(row('Webhook', `${hook.url}  ${style.dim(hook.events?.join(', ') ?? 'all events')}`));
  for (const hook of config.webhooks) if (hook.gateway && hook.gateway !== 'razorpay') lines.push(row('', style.dim(`↳ ${hook.url} receives ${hook.gateway} webhooks`)));
  if (config.odds) lines.push(row('Simulator', `success ${config.odds.success} · pending ${config.odds.pending} · failure ${config.odds.failure}`));
  if (config.persist) lines.push(row('Data', config.persist));
  if (config.seed) lines.push(row('Seed', config.seed));
  if (input.generatedPassword) lines.push(row('Password', `${input.generatedPassword}  ${style.dim('(generated dashboard password)')}`));
  if (config.allowPublic) {
    lines.push('', style.red(`  WARNING: listening on ${config.host}. Anyone who can reach this address can use SandPay.`), style.red('  It is a test tool: never put it on the public internet.'));
  }
  lines.push('', style.dim('  Independent project, not affiliated with any gateway. Press Ctrl+C to stop.'), '');
  return lines.join('\n');
}
