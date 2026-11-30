// Runs the full compatibility suite against an in-process SandPay with every gateway.
import { AVAILABLE_GATEWAYS, createSandPay, type SandPay } from '@sandpay/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminHooks, DRIVERS, formatMatrix, runCompatSuite, SCENARIOS, type ScenarioResult } from './index.ts';

const GATEWAYS = AVAILABLE_GATEWAYS().filter((g) => DRIVERS[g]);

let sandpay: SandPay;
let base: string;
let results: ScenarioResult[];

beforeAll(async () => {
  sandpay = await createSandPay({ port: 0, seed: 'compat', refundDelaySeconds: 5 }, { dashboardDir: null, adminToken: 'compat-token' });
  base = await sandpay.listen();
  results = await runCompatSuite({ baseUrl: base, gateways: GATEWAYS, hooks: adminHooks(base, 'compat-token'), runId: 'test' });
}, 60_000);

afterAll(async () => {
  await sandpay.close();
});

describe('cross-gateway compatibility', () => {
  it('runs every scenario on every gateway', () => {
    expect(GATEWAYS).toEqual(AVAILABLE_GATEWAYS());
    expect(results).toHaveLength(GATEWAYS.length * SCENARIOS.length);
  });

  for (const gateway of GATEWAYS) {
    for (const scenario of SCENARIOS) {
      it(`${gateway}: ${scenario.title}`, () => {
        const result = results.find((r) => r.gateway === gateway && r.scenario === scenario.id);
        expect(result?.detail).toBeDefined();
        expect(result?.ok, result?.detail).toBe(true);
      });
    }
  }

  it('gives every gateway the same trace for the same story', () => {
    for (const scenario of SCENARIOS) {
      const traces = new Set(results.filter((r) => r.scenario === scenario.id).map((r) => r.detail));
      expect([...traces], scenario.id).toHaveLength(1);
    }
  });

  it('prints a pass/fail matrix', () => {
    const text = formatMatrix(results);
    expect(text).toContain('scenario  ');
    expect(text).toContain(`${results.length}/${results.length} passed`);
  });
});
