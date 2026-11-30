// Where each gateway's SDK or HTTP client should point when SandPay is running. Most SDKs
// take a base URL; Stripe's Node SDK takes host/port/protocol instead (stripeOptions).
import { DEFAULT_URL, normalizeBaseUrl } from './index.ts';

export type SandPayGateway = 'razorpay' | 'phonepe' | 'cashfree' | 'payu' | 'paytm' | 'ccavenue' | 'easebuzz' | 'instamojo' | 'juspay' | 'pinelabs' | 'zaakpay' | 'billdesk' | 'airpay' | 'stripe' | 'paypal';

/** Path appended to the SandPay URL, matching what each gateway's SDK expects as its base. */
export const GATEWAY_BASES: Readonly<Record<SandPayGateway, string>> = {
  razorpay: '', // the SDK adds /v1
  phonepe: '/apis/pg-sandbox',
  cashfree: '/pg',
  payu: '',
  paytm: '',
  ccavenue: '',
  easebuzz: '',
  instamojo: '',
  juspay: '/juspay',
  pinelabs: '/api',
  zaakpay: '',
  billdesk: '',
  airpay: '',
  stripe: '/stripe', // stripe-python api_base; stripe-node uses stripeOptions()
  paypal: '',
};

/** The base URL to give gateway `gateway`'s SDK or HTTP client. */
export function sandpayUrl(gateway: SandPayGateway, baseUrl: string = process.env.SANDPAY_URL ?? DEFAULT_URL): string {
  return `${normalizeBaseUrl(baseUrl)}${GATEWAY_BASES[gateway]}`;
}

/** Every gateway's base URL at once. */
export function sandpayUrls(baseUrl: string = process.env.SANDPAY_URL ?? DEFAULT_URL): Record<SandPayGateway, string> {
  return Object.fromEntries(Object.keys(GATEWAY_BASES).map((g) => [g, sandpayUrl(g as SandPayGateway, baseUrl)])) as Record<SandPayGateway, string>;
}

/**
 * Options for `new Stripe(key, stripeOptions())`. SandPay answers stripe-node on /v1 when the
 * request carries an sk_test_ key, so only the host changes.
 */
export function stripeOptions(baseUrl: string = process.env.SANDPAY_URL ?? DEFAULT_URL): { host: string; port: number; protocol: 'http' | 'https' } {
  const url = new URL(normalizeBaseUrl(baseUrl));
  const protocol = url.protocol === 'https:' ? 'https' : 'http';
  return { host: url.hostname, port: url.port ? Number(url.port) : protocol === 'https' ? 443 : 80, protocol };
}
