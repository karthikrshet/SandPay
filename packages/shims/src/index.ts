// @sandpay/shim-node — build the official Razorpay Node SDK client pointed at SandPay.
// The SDK has no host option (see docs/adr/0003), so this sets the base URL on its
// internal axios instance and makes "server not running" errors readable.
import type Razorpay from 'razorpay';

export const DEFAULT_URL = 'http://127.0.0.1:4010';
export const DEMO_KEY_ID = 'rzp_test_SandPayDemo001';
export const DEMO_KEY_SECRET = 'sandpay_demo_secret';
export * from './gateways.ts';

interface AxiosLike {
  defaults: { baseURL?: string };
  interceptors: { response: { use(onFulfilled: undefined, onRejected: (error: unknown) => unknown): number } };
}

/** Drops trailing slashes in one pass. A `/\/+$/` regex is quadratic on long runs of slashes. */
function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end--;
  return text.slice(0, end);
}

/** The SDK adds /v1 itself, so the base URL must be the host only. */
export function normalizeBaseUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new TypeError(`SandPay URL must be http(s): ${url}`);
  return `${parsed.origin}${trimTrailingSlashes(trimTrailingSlashes(parsed.pathname).replace(/\/v1$/, ''))}`;
}

function axiosOf(client: Razorpay): AxiosLike {
  const rq = (client as unknown as { api?: { rq?: AxiosLike } }).api?.rq;
  if (!rq?.defaults || !rq.interceptors) {
    throw new Error('This razorpay SDK version is not supported by @sandpay/shim-node (no api.rq). Please open an issue with your SDK version.');
  }
  return rq;
}

/** Points an existing SDK client at SandPay. Returns the same client. */
export function pointAtSandPay<T extends Razorpay>(client: T, baseUrl: string = DEFAULT_URL): T {
  const rq = axiosOf(client);
  const url = normalizeBaseUrl(baseUrl);
  rq.defaults.baseURL = url;
  rq.interceptors.response.use(undefined, (error: unknown) => {
    const err = error as { response?: unknown; message?: string };
    if (err.response) throw error;
    // The SDK's error handler reads error.response.status/data.error; without a response it
    // crashes with a TypeError. Give it a response so callers get the usual { statusCode, error }.
    throw Object.assign(new Error(`Could not reach SandPay at ${url}`), {
      response: {
        status: 503,
        data: {
          error: {
            code: 'SERVER_ERROR',
            description: `Could not reach SandPay at ${url}. Is it running? Start it with: npx sandpay (${err.message ?? 'network error'})`,
            source: 'NA',
            step: 'NA',
            reason: 'sandpay_unreachable',
            metadata: {},
          },
        },
      },
    });
  });
  return client;
}

export interface SandPayClientOptions {
  key_id?: string;
  key_secret?: string;
  /** Defaults to $SANDPAY_URL, then http://127.0.0.1:4010. */
  baseUrl?: string;
}

/** Creates an official SDK client already pointed at SandPay. */
export function createSandPayClient(RazorpayClass: typeof Razorpay, options: SandPayClientOptions = {}): Razorpay {
  const client = new RazorpayClass({
    key_id: options.key_id ?? process.env.SANDPAY_KEY_ID ?? DEMO_KEY_ID,
    key_secret: options.key_secret ?? process.env.SANDPAY_KEY_SECRET ?? DEMO_KEY_SECRET,
  });
  return pointAtSandPay(client, options.baseUrl ?? process.env.SANDPAY_URL ?? DEFAULT_URL);
}
