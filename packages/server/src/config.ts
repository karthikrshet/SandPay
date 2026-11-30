// Server configuration with safe defaults: loopback only, test keys only.
import { isTestKeyId, type ApiKey } from '@sandpay/provider-razorpay';
import { AVAILABLE_GATEWAYS } from './gateways.ts';
import { GATEWAYS, isGatewayId, type ApiFaults, type GatewayId } from '@sandpay/core';
import { assertTestCredential, isOutageMode, validateOdds, type OutageMode, type GatewayCredential, type OutcomeOdds } from '@sandpay/gateway-kit';
import { BlockedTargetError, validateTargetUrl, type FaultConfig } from '@sandpay/webhooks';

export interface WebhookConfig {
  url: string;
  secret: string;
  /** Only these events; all when omitted. */
  events?: string[];
  /** Which gateway's events and signature scheme this endpoint receives. Razorpay when omitted. */
  gateway?: GatewayId;
}

export type OtherGateway = Exclude<GatewayId, 'razorpay'>;

export const DEFAULT_WEBHOOK_SECRET = 'sandpay_webhook_secret';

/** Shipped demo credentials. Public on purpose: they only ever work against SandPay. */
export const DEMO_KEY: ApiKey = { keyId: 'rzp_test_SandPayDemo001', keySecret: 'sandpay_demo_secret' };

export interface SandPayConfig {
  port: number;
  host: string;
  /** Required, together with a dashboard password, to listen on a non-loopback address. */
  allowPublic: boolean;
  dashboardPassword: string | null;
  keys: ApiKey[];
  /** Seed for ids and scenario randomness. */
  seed: string | null;
  /** Path of a JSONL event log to keep data between runs. */
  persist: string | null;
  autoCapture: boolean;
  /** Seconds before a pending refund is processed. */
  refundDelaySeconds: number;
  /** Days from capture to settlement (T+N). */
  settlementDays: number;
  /** account_id in webhook envelopes. */
  accountId: string;
  webhooks: WebhookConfig[];
  /** Webhook failure injection. */
  faults: Partial<FaultConfig>;
  /** API failure injection (429, 500, latency). */
  apiFaults: Partial<ApiFaults>;
  /** Origins besides localhost allowed to load and use checkout.js. */
  allowedOrigins: string[];
  /** Print one redacted line per request. */
  log: boolean;
  /** Gateways to emulate. All five by default. */
  gateways: GatewayId[];
  /** Credentials per non-Razorpay gateway; the public demo credentials when omitted. */
  credentials: Partial<Record<OtherGateway, GatewayCredential[]>>;
  /** Payment simulator odds for "Auto" and server-to-server payments; none = always succeed. */
  odds: OutcomeOdds | null;
  /** Shown on hosted pay pages. */
  merchantName: string;
  /** Gateways that start degraded or down (outage mode). */
  outages: Partial<Record<GatewayId, OutageMode>>;
}

export const DEFAULT_CONFIG: SandPayConfig = {
  port: 4010,
  host: '127.0.0.1',
  allowPublic: false,
  dashboardPassword: null,
  keys: [DEMO_KEY],
  seed: null,
  persist: null,
  autoCapture: true,
  refundDelaySeconds: 5,
  settlementDays: 2,
  accountId: 'acc_SandPayDemo001',
  webhooks: [],
  faults: {},
  apiFaults: {},
  allowedOrigins: [],
  log: false,
  gateways: AVAILABLE_GATEWAYS(),
  credentials: {},
  odds: null,
  merchantName: 'SandPay Demo Store',
  outages: {},
};

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '::1' || host === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function resolveConfig(overrides: Partial<SandPayConfig> = {}): SandPayConfig {
  const config: SandPayConfig = { ...DEFAULT_CONFIG, ...overrides };
  if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535) throw new ConfigError(`invalid port ${config.port}`);
  if (!isLoopbackHost(config.host)) {
    if (!config.allowPublic) {
      throw new ConfigError(`refusing to listen on ${config.host}: SandPay binds to 127.0.0.1 only. Pass --allow-public (and a dashboard password) if you really mean it.`);
    }
    if (!config.dashboardPassword) throw new ConfigError('listening on a public address requires a dashboard password (--dashboard-password)');
  }
  if (config.keys.length === 0) throw new ConfigError('at least one API key is required');
  for (const key of config.keys) {
    if (!isTestKeyId(key.keyId)) throw new ConfigError(`key ${key.keyId.slice(0, 9)}… is not a test key; SandPay only accepts rzp_test_ or sp_test_ keys`);
    if (!key.keySecret) throw new ConfigError(`key ${key.keyId} has no secret`);
  }
  if (!Number.isInteger(config.refundDelaySeconds) || config.refundDelaySeconds < 0) throw new ConfigError('refundDelaySeconds must be a non-negative integer');
  if (!Number.isInteger(config.settlementDays) || config.settlementDays < 0) throw new ConfigError('settlementDays must be a non-negative integer');
  for (const webhook of config.webhooks) {
    try {
      validateTargetUrl(webhook.url);
    } catch (error) {
      throw new ConfigError(error instanceof BlockedTargetError ? error.message : `invalid webhook URL ${webhook.url}`);
    }
    if (!webhook.secret) throw new ConfigError(`webhook ${webhook.url} needs a secret`);
  }
  if (config.gateways.length === 0) throw new ConfigError('enable at least one gateway');
  for (const gateway of config.gateways) {
    if (!isGatewayId(gateway)) throw new ConfigError(`unknown gateway "${String(gateway)}" (use ${GATEWAYS.join(', ')})`);
    if (!AVAILABLE_GATEWAYS().includes(gateway)) throw new ConfigError(`gateway "${gateway}" is not available in this build`);
  }
  for (const [gateway, credentials] of Object.entries(config.credentials) as [OtherGateway, GatewayCredential[]][]) {
    for (const credential of credentials) {
      try {
        assertTestCredential(gateway, credential);
      } catch (error) {
        throw new ConfigError(error instanceof Error ? error.message : String(error));
      }
    }
  }
  for (const [gateway, mode] of Object.entries(config.outages)) {
    if (!isGatewayId(gateway)) throw new ConfigError(`outage for unknown gateway "${gateway}"`);
    if (!isOutageMode(mode)) throw new ConfigError(`outage mode for ${gateway} must be up, degraded or down`);
  }
  for (const webhook of config.webhooks) {
    if (webhook.gateway !== undefined && !isGatewayId(webhook.gateway)) throw new ConfigError(`webhook ${webhook.url} has an unknown gateway`);
  }
  if (config.odds) {
    try {
      config.odds = validateOdds(config.odds);
    } catch (error) {
      throw new ConfigError(error instanceof Error ? error.message : String(error));
    }
  }
  for (const origin of config.allowedOrigins) {
    if (!/^https?:\/\/[^/]+$/.test(origin)) throw new ConfigError(`allowed origin must look like https://host[:port], got ${origin}`);
  }
  return config;
}
