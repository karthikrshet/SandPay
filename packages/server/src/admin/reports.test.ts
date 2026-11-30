import { createEngine, createManualClock } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { settlementReport, toCsv } from './reports.ts';

describe('settlement reports', () => {
  it('lists payments and refunds per gateway with totals and settlement details', () => {
    const engine = createEngine({ seed: 'report', clock: createManualClock(Date.UTC(2026, 10, 30, 6)), config: { settlementDays: 0, refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const a = engine.createOrder({ amount: 10_000, receipt: 'CF-1', gateway: 'cashfree' });
    const paid = engine.attemptPayment({ orderId: a.id, method: 'upi', outcome: { kind: 'success' } });
    const b = engine.createOrder({ amount: 5_000, receipt: '=HYPERLINK("x")', gateway: 'payu' });
    engine.attemptPayment({ orderId: b.id, method: 'card', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, { amount: 2_000 });
    engine.advanceTime(1000);
    engine.settleDue();
    const report = settlementReport(engine);
    expect(report.rows.map((r) => [r.gateway, r.type, r.status])).toEqual([['cashfree', 'payment', 'settled'], ['cashfree', 'refund', 'settled'], ['payu', 'payment', 'settled']]);
    expect(report.totals.cashfree).toMatchObject({ gross: '100.00', refunds: '20.00' });
    expect(Number(report.totals.cashfree?.net)).toBeCloseTo(100 - Number(report.totals.cashfree?.fees) - 20, 2);
    expect(settlementReport(engine, { gateway: 'payu' }).rows).toHaveLength(1);
    const csv = toCsv(report.rows);
    expect(csv.split('\r\n')[0]).toBe('gateway,type,order_reference,order_id,entity_id,method,captured_at,amount,fee,tax,net,status,settlement_id,settled_at,utr');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(',-20.00,');
  });
});

describe('GET /_sandpay/api/reports/settlements', () => {
  it('serves JSON and CSV and validates the gateway', async () => {
    const { createSandPay } = await import('../index.ts');
    const sandpay = await createSandPay({ seed: 'report-api' });
    const headers = { authorization: `Bearer ${sandpay.adminAuth.token}` };
    const json = await sandpay.app.inject({ method: 'GET', url: '/_sandpay/api/reports/settlements?gateway=cashfree', headers });
    expect(json.json()).toEqual({ rows: [], totals: {} });
    const csv = await sandpay.app.inject({ method: 'GET', url: '/_sandpay/api/reports/settlements?format=csv', headers });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('sandpay-settlements-all.csv');
    expect((await sandpay.app.inject({ method: 'GET', url: '/_sandpay/api/reports/settlements?gateway=square', headers })).statusCode).toBe(400);
    await sandpay.app.close();
  });
});
