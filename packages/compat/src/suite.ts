// The compatibility suite: the same customer stories, run through every gateway's own
// API. A gateway passes a scenario when it reports the same normalised result as the
// others. Run it against SandPay to check your mapping, or to check SandPay itself.
import { randomBytes } from 'node:crypto';
import type { GatewayId, PaymentMethod } from '@sandpay/core';
import { DRIVERS, type Driver } from './drivers.ts';
import { request } from './http.ts';
import type { NormalRefundState, NormalState } from './normalize.ts';

export interface SuiteHooks {
  /** Makes the bank answer "yes" to the pending payment on this order. */
  resolvePending(gateway: GatewayId, ref: string): Promise<void>;
  /** Moves emulator time forward. */
  advanceTime(ms: number): Promise<void>;
}

export interface Scenario {
  id: string;
  title: string;
  run(driver: Driver, ref: string, hooks: SuiteHooks): Promise<string[]>;
}

export interface ScenarioResult {
  gateway: GatewayId;
  scenario: string;
  ok: boolean;
  /** Observed states, in order (the "trace"), or the error message. */
  detail: string;
  ms: number;
}

const expectState = async (driver: Driver, ref: string, want: NormalState, trace: string[]) => {
  const got = await driver.status(ref);
  trace.push(got);
  if (got !== want) throw new Error(`expected ${want}, got ${got} (trace: ${trace.join(' → ')})`);
};

const expectRefund = async (driver: Driver, ref: string, refundRef: string, want: NormalRefundState, trace: string[]) => {
  const got = await driver.refundStatus(ref, refundRef);
  trace.push(`refund:${got}`);
  if (got !== want) throw new Error(`expected refund ${want}, got ${got} (trace: ${trace.join(' → ')})`);
};

const flow = (method: PaymentMethod) => method;

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'success',
    title: 'Pays successfully by UPI',
    async run(driver, ref) {
      const trace: string[] = [];
      await driver.createOrder(ref, 49_900);
      await expectState(driver, ref, 'created', trace);
      await driver.pay(ref, 'success', flow('upi'));
      await expectState(driver, ref, 'paid', trace);
      return trace;
    },
  },
  {
    id: 'declined',
    title: 'Reports a declined card',
    async run(driver, ref) {
      const trace: string[] = [];
      await driver.createOrder(ref, 49_900);
      await driver.pay(ref, 'insufficient_funds', 'card');
      await expectState(driver, ref, 'failed', trace);
      return trace;
    },
  },
  {
    id: 'retry',
    title: 'Succeeds on a retry after a decline',
    async run(driver, ref) {
      const trace: string[] = [];
      await driver.createOrder(ref, 49_900);
      await driver.pay(ref, 'insufficient_funds', 'card');
      await expectState(driver, ref, 'failed', trace);
      await driver.pay(ref, 'success', 'netbanking');
      await expectState(driver, ref, 'paid', trace);
      return trace;
    },
  },
  {
    id: 'pending',
    title: 'Keeps an unapproved UPI payment pending, then completes it',
    async run(driver, ref, hooks) {
      const trace: string[] = [];
      await driver.createOrder(ref, 49_900);
      await driver.pay(ref, 'pending', 'upi');
      await expectState(driver, ref, 'pending', trace);
      await hooks.resolvePending(driver.gateway, driver.reference?.(ref) ?? ref);
      await expectState(driver, ref, 'paid', trace);
      return trace;
    },
  },
  {
    id: 'refund',
    title: 'Refunds part of a payment',
    async run(driver, ref, hooks) {
      const trace: string[] = [];
      await driver.createOrder(ref, 49_900);
      await driver.pay(ref, 'success', 'paylater');
      await expectState(driver, ref, 'paid', trace);
      const refundRef = `${ref}-r1`;
      await driver.refund(ref, refundRef, 10_000);
      await expectRefund(driver, ref, refundRef, 'pending', trace);
      await hooks.advanceTime(10_000);
      await expectRefund(driver, ref, refundRef, 'processed', trace);
      return trace;
    },
  },
];

export interface SuiteOptions {
  baseUrl: string;
  gateways: readonly GatewayId[];
  hooks: SuiteHooks;
  /** Only these scenario ids; all when omitted. */
  scenarios?: readonly string[];
  /** Prefix for merchant references, so repeated runs never collide. */
  runId?: string;
  onResult?: (result: ScenarioResult) => void;
}

export async function runCompatSuite(options: SuiteOptions): Promise<ScenarioResult[]> {
  const runId = options.runId ?? randomBytes(4).toString('hex');
  const scenarios = SCENARIOS.filter((s) => !options.scenarios || options.scenarios.includes(s.id));
  const results: ScenarioResult[] = [];
  for (const gateway of options.gateways) {
    const make = DRIVERS[gateway];
    if (!make) throw new Error(`no compat driver for ${gateway}`);
    const driver = make(options.baseUrl);
    for (const [index, scenario] of scenarios.entries()) {
      const ref = `cmp-${runId}-${gateway.slice(0, 2)}-${index}`;
      const started = performance.now();
      let result: ScenarioResult;
      try {
        const trace = await scenario.run(driver, ref, options.hooks);
        result = { gateway, scenario: scenario.id, ok: true, detail: trace.join(' → '), ms: Math.round(performance.now() - started) };
      } catch (error) {
        result = { gateway, scenario: scenario.id, ok: false, detail: error instanceof Error ? error.message : String(error), ms: Math.round(performance.now() - started) };
      }
      results.push(result);
      options.onResult?.(result);
    }
  }
  return results;
}

/** Hooks that use SandPay's dashboard API (the `sandpay compat` command uses these). */
export function adminHooks(baseUrl: string, token: string): SuiteHooks {
  const call = async <T>(path: string, init: { method?: string; json?: unknown } = {}) => {
    const response = await request(`${baseUrl}/_sandpay/api${path}`, { headers: { authorization: `Bearer ${token}` }, ...(init.method && { method: init.method }), ...(init.json !== undefined && { json: init.json }) });
    if (response.status >= 400) throw new Error(`dashboard API ${path} failed with HTTP ${response.status}: ${response.text.slice(0, 200)}`);
    return response.json<T>();
  };
  return {
    async resolvePending(gateway, ref) {
      const { items } = await call<{ items: { id: string; receipt: string | null; reference?: string | null }[] }>(`/orders?gateway=${gateway}&q=${encodeURIComponent(ref)}`);
      const order = items.find((o) => o.receipt === ref);
      if (!order) throw new Error(`order ${ref} not found on ${gateway}`);
      const detail = await call<{ payments: { id: string; status: string }[] }>(`/orders/${order.id}`);
      const pending = detail.payments.find((p) => p.status === 'created');
      if (!pending) throw new Error(`order ${ref} has no pending payment`);
      await call(`/payments/${pending.id}/resolve`, { method: 'POST', json: { outcome: 'success' } });
    },
    async advanceTime(ms) {
      await call('/time/advance', { method: 'POST', json: { duration: `${Math.ceil(ms / 1000)}s` } });
    },
  };
}

/** A gateway × scenario matrix for terminals. */
export function formatMatrix(results: readonly ScenarioResult[]): string {
  const gateways = [...new Set(results.map((r) => r.gateway))];
  const scenarios = [...new Set(results.map((r) => r.scenario))];
  const width = Math.max(...scenarios.map((s) => s.length), 8) + 2;
  const header = 'scenario'.padEnd(width) + gateways.map((g) => g.padEnd(10)).join('');
  const rows = scenarios.map((s) => s.padEnd(width) + gateways.map((g) => (results.find((r) => r.gateway === g && r.scenario === s)?.ok ? 'pass' : 'FAIL').padEnd(10)).join(''));
  const failures = results.filter((r) => !r.ok).map((r) => `  ✗ ${r.gateway} / ${r.scenario}: ${r.detail}`);
  const passed = results.filter((r) => r.ok).length;
  return [header, ...rows, '', `${passed}/${results.length} passed`, ...failures].join('\n');
}
