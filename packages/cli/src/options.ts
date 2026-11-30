// Turns flags, environment variables and an optional config file into server config.
// Precedence: defaults < sandpay.config.json < SANDPAY_* env < flags.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { GATEWAYS, isGatewayId, type GatewayId } from '@sandpay/core';
import { parseOdds, parseOutages } from '@sandpay/gateway-kit';
import { AVAILABLE_GATEWAYS, DEFAULT_WEBHOOK_SECRET, type SandPayConfig } from '@sandpay/server';

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const START_FLAGS = {
  port: { type: 'string', short: 'p' },
  host: { type: 'string' },
  'allow-public': { type: 'boolean' },
  'dashboard-password': { type: 'string' },
  persist: { type: 'string' },
  record: { type: 'string' },
  seed: { type: 'string' },
  key: { type: 'string', multiple: true },
  webhook: { type: 'string', multiple: true },
  'webhook-secret': { type: 'string' },
  'webhook-events': { type: 'string' },
  'no-auto-capture': { type: 'boolean' },
  'refund-delay': { type: 'string' },
  'settlement-days': { type: 'string' },
  'allowed-origin': { type: 'string', multiple: true },
  fault: { type: 'string', multiple: true },
  gateways: { type: 'string', short: 'g' },
  'webhook-gateway': { type: 'string' },
  odds: { type: 'string' },
  outage: { type: 'string' },
  'merchant-name': { type: 'string' },
  config: { type: 'string' },
  open: { type: 'boolean' },
  log: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

const FAULT_NAMES: Record<string, ['faults', keyof NonNullable<SandPayConfig['faults']>] | ['apiFaults', keyof NonNullable<SandPayConfig['apiFaults']>]> = {
  duplicate: ['faults', 'duplicateRate'],
  'out-of-order': ['faults', 'outOfOrderRate'],
  unsigned: ['faults', 'unsignedRate'],
  delay: ['faults', 'delayMs'],
  'rate-limit': ['apiFaults', 'rateLimitRate'],
  'server-error': ['apiFaults', 'serverErrorRate'],
  'api-delay': ['apiFaults', 'delayMs'],
  reset: ['apiFaults', 'resetRate'],
};

/** "phonepe,cashfree" or "all" → gateway ids. */
export function parseGateways(value: string): GatewayId[] {
  if (value.trim() === 'all') return AVAILABLE_GATEWAYS();
  const ids = value.split(',').map((g) => g.trim().toLowerCase()).filter(Boolean);
  for (const id of ids) if (!isGatewayId(id)) throw new UsageError(`--gateways takes ${GATEWAYS.join(', ')} or all, got "${id}"`);
  if (ids.length === 0) throw new UsageError('--gateways needs at least one gateway');
  return [...new Set(ids)] as GatewayId[];
}

function parseOddsFlag(value: string): NonNullable<SandPayConfig['odds']> {
  try {
    return parseOdds(value);
  } catch (error) {
    throw new UsageError(`--odds: ${error instanceof Error ? error.message : String(error)} (e.g. --odds success=0.8,pending=0.1,failure=0.1)`);
  }
}

const int = (name: string, value: string): number => {
  if (!/^\d+$/.test(value)) throw new UsageError(`--${name} must be a whole number, got "${value}"`);
  return Number(value);
};

function parseKey(value: string): { keyId: string; keySecret: string } {
  const index = value.indexOf(':');
  if (index < 1 || index === value.length - 1) throw new UsageError(`--key must look like rzp_test_xxx:secret, got "${value.slice(0, 12)}…"`);
  return { keyId: value.slice(0, index), keySecret: value.slice(index + 1) };
}

function parseFault(value: string): { target: 'faults' | 'apiFaults'; key: string; number: number } {
  const [name = '', raw = ''] = value.split('=');
  const entry = FAULT_NAMES[name];
  const number = Number(raw);
  if (!entry || raw === '' || !Number.isFinite(number)) throw new UsageError(`--fault must be one of ${Object.keys(FAULT_NAMES).join(', ')}=<number>, got "${value}"`);
  return { target: entry[0], key: entry[1], number };
}

function readConfigFile(path: string | undefined, cwd: string, required: boolean): Partial<SandPayConfig> {
  const file = resolve(cwd, path ?? 'sandpay.config.json');
  if (!existsSync(file)) {
    if (required) throw new UsageError(`config file not found: ${file}`);
    return {};
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Partial<SandPayConfig>;
  } catch (error) {
    throw new UsageError(`could not read ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function fromEnv(env: NodeJS.ProcessEnv): Partial<SandPayConfig> {
  const config: Partial<SandPayConfig> = {};
  if (env.SANDPAY_PORT) config.port = int('SANDPAY_PORT', env.SANDPAY_PORT);
  if (env.SANDPAY_HOST) config.host = env.SANDPAY_HOST;
  if (env.SANDPAY_ALLOW_PUBLIC === '1' || env.SANDPAY_ALLOW_PUBLIC === 'true') config.allowPublic = true;
  if (env.SANDPAY_DASHBOARD_PASSWORD) config.dashboardPassword = env.SANDPAY_DASHBOARD_PASSWORD;
  if (env.SANDPAY_SEED) config.seed = env.SANDPAY_SEED;
  if (env.SANDPAY_PERSIST) config.persist = env.SANDPAY_PERSIST;
  if (env.SANDPAY_KEY_ID && env.SANDPAY_KEY_SECRET) config.keys = [{ keyId: env.SANDPAY_KEY_ID, keySecret: env.SANDPAY_KEY_SECRET }];
  if (env.SANDPAY_GATEWAYS) config.gateways = parseGateways(env.SANDPAY_GATEWAYS);
  if (env.SANDPAY_ODDS) config.odds = parseOddsFlag(env.SANDPAY_ODDS);
  if (env.SANDPAY_WEBHOOK_URL) config.webhooks = [{ url: env.SANDPAY_WEBHOOK_URL, secret: env.SANDPAY_WEBHOOK_SECRET ?? DEFAULT_WEBHOOK_SECRET }];
  return config;
}

export interface StartOptions {
  config: Partial<SandPayConfig>;
  open: boolean;
  help: boolean;
}

export function parseStartOptions(argv: string[], env: NodeJS.ProcessEnv = {}, cwd = process.cwd()): StartOptions {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: START_FLAGS, allowPositionals: false, strict: true });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const v = parsed.values;
  const config: Partial<SandPayConfig> = { ...readConfigFile(v.config, cwd, v.config !== undefined), ...fromEnv(env) };

  if (v.port !== undefined) config.port = int('port', v.port);
  if (v.host !== undefined) config.host = v.host;
  if (v['allow-public']) config.allowPublic = true;
  if (v['dashboard-password'] !== undefined) config.dashboardPassword = v['dashboard-password'];
  if (v.persist !== undefined) config.persist = resolve(cwd, v.persist);
  // --record is --persist under the name used for record-and-replay.
  if (v.record !== undefined) config.persist = resolve(cwd, v.record);
  if (v.seed !== undefined) config.seed = v.seed;
  if (v.key?.length) config.keys = v.key.map(parseKey);
  if (v.webhook?.length) {
    const secret = v['webhook-secret'] ?? env.SANDPAY_WEBHOOK_SECRET ?? DEFAULT_WEBHOOK_SECRET;
    const events = v['webhook-events']?.split(',').map((e) => e.trim()).filter(Boolean);
    const gateway = v['webhook-gateway'] === undefined ? undefined : parseGateways(v['webhook-gateway'])[0];
    config.webhooks = v.webhook.map((url) => ({ url, secret, ...(events?.length && { events }), ...(gateway && { gateway }) }));
  }
  if (v.gateways !== undefined) config.gateways = parseGateways(v.gateways);
  if (v.odds !== undefined) config.odds = parseOddsFlag(v.odds);
  if (v['merchant-name'] !== undefined) config.merchantName = v['merchant-name'];
  if (v.outage !== undefined) {
    try {
      config.outages = parseOutages(v.outage);
    } catch (error) {
      throw new UsageError(`--outage: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (v['no-auto-capture']) config.autoCapture = false;
  if (v['refund-delay'] !== undefined) config.refundDelaySeconds = int('refund-delay', v['refund-delay']);
  if (v['settlement-days'] !== undefined) config.settlementDays = int('settlement-days', v['settlement-days']);
  if (v['allowed-origin']?.length) config.allowedOrigins = v['allowed-origin'];
  if (v.log) config.log = true;
  for (const fault of (v.fault ?? []).map(parseFault)) {
    config[fault.target] = { ...config[fault.target], [fault.key]: fault.number };
  }

  return { config, open: v.open ?? false, help: v.help ?? false };
}
