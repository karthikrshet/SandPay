// Test credentials per gateway. SandPay never talks to a real gateway, but a developer
// could still paste production secrets into its config; each gateway's live-looking
// credentials are refused so they never end up in logs or event files.
import type { GatewayId } from '@sandpay/core';

export interface GatewayCredential {
  /** Public id: PhonePe client id, Cashfree app id, PayU key, Paytm MID. */
  id: string;
  /** Secret: PhonePe client secret, Cashfree secret key, PayU salt, Paytm merchant key. */
  secret: string;
  /** PhonePe client version / Paytm website name and similar extras. */
  extra?: Record<string, string>;
}

/** Shipped demo credentials. Public on purpose: they only ever work against SandPay. */
/** Every gateway except Razorpay (which keeps its own key handling). */
export type CredentialGateway = Exclude<GatewayId, 'razorpay'>;

export const DEMO_CREDENTIALS = {
  phonepe: { id: 'SANDPAYTEST_CLIENT', secret: 'sandpay_phonepe_secret', extra: { clientVersion: '1', merchantId: 'SANDPAYTESTMID', saltKey: 'sandpay-phonepe-salt', saltIndex: '1' } },
  cashfree: { id: 'TEST_SANDPAY_APP_ID', secret: 'cfsk_ma_test_sandpay_secret' },
  payu: { id: 'sp_test_key', secret: 'sp_test_salt' },
  paytm: { id: 'SANDPAYTEST0000001', secret: 'SandPayPaytmKey1', extra: { website: 'WEBSTAGING' } },
  easebuzz: { id: 'SANDPAYTESTKEY', secret: 'SANDPAYTESTSALT' },
  pinelabs: { id: 'sandpay-test-client', secret: 'sandpay_plural_secret', extra: { merchantId: 'SANDPAYUAT01' } },
  zaakpay: { id: 'sandpaytestmerchant0000000000001', secret: 'sandpay_zaakpay_secret_key' },
  billdesk: { id: 'SANDPAYUAT', secret: 'sandpay_billdesk_hmac_secret', extra: { clientId: 'sandpayuat' } },
  airpay: { id: 'SANDPAYTEST', secret: 'sandpay_airpay_secret', extra: { username: 'sandpayuser', password: 'sandpaypass' } },
  // Underscores keep this obviously fake key from looking like a real Stripe secret.
  stripe: { id: 'sk_test_sandpay_demo_key', secret: 'whsec_sandpay_demo' },
  paypal: { id: 'SandPaySandboxClientId', secret: 'SandPaySandboxSecret', extra: { webhookId: 'SANDPAYWEBHOOK0001' } },
  juspay: { id: 'SANDPAYTESTAPIKEY', secret: 'sandpay_response_key', extra: { merchantId: 'sandpay_test' } },
  instamojo: { id: 'test_sandpay_client', secret: 'test_sandpay_secret', extra: { salt: 'sandpay_instamojo_salt' } },
  ccavenue: { id: 'AVSP00SANDPAYTEST', secret: 'SANDPAYCCAVENUEWORKINGKEY0000001', extra: { merchantId: 'SANDPAYTEST1' } },
} as const satisfies Partial<Record<CredentialGateway, GatewayCredential>>;

/** Rules that mark a credential as test-only, per gateway, with a message when it fails. */
const TEST_RULES: Readonly<Partial<Record<CredentialGateway, { test: (c: GatewayCredential) => boolean; hint: string }>>> = {
  phonepe: { test: (c) => /TEST|SANDBOX|UAT/i.test(c.id), hint: 'PhonePe client ids must contain TEST, SANDBOX or UAT' },
  cashfree: { test: (c) => c.id.startsWith('TEST') && !c.secret.includes('_prod_'), hint: 'Cashfree app ids must start with TEST and secrets must not be _prod_ keys' },
  payu: { test: (c) => !/^prod/i.test(c.id), hint: 'PayU keys must not start with prod' },
  pinelabs: { test: (c) => /test|uat/i.test(c.id), hint: 'Plural client ids must contain test or uat' },
  zaakpay: { test: (c) => /test/i.test(c.id), hint: 'Zaakpay staging merchant identifiers must contain test' },
  billdesk: { test: (c) => /uat|test/i.test(c.id), hint: 'BillDesk UAT merchant ids must contain UAT or TEST' },
  airpay: { test: (c) => /test/i.test(c.id), hint: 'Airpay sandbox merchant ids must contain TEST' },
  stripe: { test: (c) => /^(sk|rk)_test_/.test(c.id), hint: 'Stripe keys must be sk_test_ or rk_test_ keys; live keys are refused' },
  paypal: { test: (c) => /sandbox|test/i.test(c.id), hint: 'PayPal client ids must be sandbox apps (contain Sandbox or Test)' },
  juspay: { test: (c) => /test/i.test(c.id) || /test/i.test(c.extra?.merchantId ?? ''), hint: 'Juspay API keys or merchant ids must contain test' },
  instamojo: { test: (c) => c.id.startsWith('test_'), hint: 'Instamojo test client ids start with test_' },
  easebuzz: { test: (c) => /TEST/i.test(c.id), hint: 'Easebuzz test keys must contain TEST' },
  ccavenue: { test: (c) => /TEST/i.test(c.id), hint: 'CCAvenue access codes must contain TEST' },
  paytm: { test: (c) => /TEST|STAG/i.test(c.id) && Buffer.byteLength(c.secret) === 16, hint: 'Paytm MIDs must contain TEST or STAG, and merchant keys are 16 bytes (AES-128)' },
};

export function assertTestCredential(gateway: CredentialGateway, credential: GatewayCredential): void {
  const rule = TEST_RULES[gateway];
  if (!credential.id || !credential.secret) throw new Error(`${gateway}: credential id and secret are required`);
  if (rule && !rule.test(credential)) throw new Error(`${gateway}: ${credential.id.slice(0, 6)}… does not look like a test credential (${rule.hint})`);
}

/** "SANDPA…" — enough to tell keys apart in logs, never the whole id. */
export const redactId = (id: string): string => (id.length <= 6 ? `${id.slice(0, 2)}…` : `${id.slice(0, 6)}…`);
