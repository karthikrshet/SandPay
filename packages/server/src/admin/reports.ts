// Settlement reports: one row per captured payment (and per settled refund), grouped by
// gateway, with fee, tax, net and the settlement it was paid out in. Served as JSON or CSV
// by the admin API and downloadable from the dashboard.
import type { Engine, GatewayId } from '@sandpay/core';

export interface ReportRow {
  gateway: GatewayId;
  type: 'payment' | 'refund';
  order_reference: string;
  order_id: string;
  entity_id: string;
  method: string;
  captured_at: string;
  amount: string;
  fee: string;
  tax: string;
  net: string;
  status: 'settled' | 'pending';
  settlement_id: string;
  settled_at: string;
  utr: string;
}

export interface ReportFilter {
  gateway?: GatewayId;
  /** Unix seconds, inclusive. */
  from?: number;
  to?: number;
}

const COLUMNS: readonly (keyof ReportRow)[] = ['gateway', 'type', 'order_reference', 'order_id', 'entity_id', 'method', 'captured_at', 'amount', 'fee', 'tax', 'net', 'status', 'settlement_id', 'settled_at', 'utr'];
const rupees = (paise: number) => (paise / 100).toFixed(2);
const ist = (seconds: number) => new Date((seconds + 19_800) * 1000).toISOString().replace('Z', '+05:30').replace(/\.\d{3}/, '');

export function settlementReport(engine: Engine, filter: ReportFilter = {}): { rows: ReportRow[]; totals: Record<string, { gross: string; fees: string; tax: string; refunds: string; net: string; settled: string; pending: string }> } {
  const settlementOf = new Map<string, { id: string; at: number; utr: string }>();
  for (const s of engine.listSettlements()) for (const id of [...s.paymentIds, ...s.refundIds]) settlementOf.set(id, { id: s.id, at: s.createdAt, utr: s.utr });
  const inRange = (t: number) => (filter.from === undefined || t >= filter.from) && (filter.to === undefined || t <= filter.to);
  const rows: ReportRow[] = [];

  for (const payment of [...engine.listPayments()].reverse()) {
    const gateway = payment.gateway ?? 'razorpay';
    if (!payment.captured || payment.capturedAt === null || (filter.gateway && gateway !== filter.gateway) || !inRange(payment.capturedAt)) continue;
    const order = payment.orderId ? engine.findOrder(payment.orderId) : undefined;
    const settlement = settlementOf.get(payment.id);
    const fee = payment.fee ?? 0;
    const tax = payment.tax ?? 0;
    rows.push({ gateway, type: 'payment', order_reference: order?.receipt ?? '', order_id: order?.id ?? '', entity_id: payment.id, method: payment.method, captured_at: ist(payment.capturedAt), amount: rupees(payment.amount), fee: rupees(fee), tax: rupees(tax), net: rupees(payment.amount - fee), status: settlement ? 'settled' : 'pending', settlement_id: settlement?.id ?? '', settled_at: settlement ? ist(settlement.at) : '', utr: settlement?.utr ?? '' });
    for (const refund of engine.listRefunds({ paymentId: payment.id })) {
      if (refund.status !== 'processed' || refund.processedAt === null) continue;
      const refundSettlement = settlementOf.get(refund.id);
      rows.push({ gateway, type: 'refund', order_reference: order?.receipt ?? '', order_id: order?.id ?? '', entity_id: refund.id, method: payment.method, captured_at: ist(refund.processedAt), amount: rupees(-refund.amount), fee: '0.00', tax: '0.00', net: rupees(-refund.amount), status: refundSettlement ? 'settled' : 'pending', settlement_id: refundSettlement?.id ?? '', settled_at: refundSettlement ? ist(refundSettlement.at) : '', utr: refundSettlement?.utr ?? '' });
    }
  }

  const totals: ReturnType<typeof settlementReport>['totals'] = {};
  const sums = new Map<string, { gross: number; fees: number; tax: number; refunds: number; net: number; settled: number; pending: number }>();
  for (const row of rows) {
    const s = sums.get(row.gateway) ?? { gross: 0, fees: 0, tax: 0, refunds: 0, net: 0, settled: 0, pending: 0 };
    const paise = (v: string) => Math.round(Number(v) * 100);
    if (row.type === 'payment') s.gross += paise(row.amount);
    else s.refunds -= paise(row.amount);
    s.fees += paise(row.fee);
    s.tax += paise(row.tax);
    s.net += paise(row.net);
    s[row.status] += paise(row.net);
    sums.set(row.gateway, s);
  }
  for (const [gateway, s] of sums) totals[gateway] = { gross: rupees(s.gross), fees: rupees(s.fees), tax: rupees(s.tax), refunds: rupees(s.refunds), net: rupees(s.net), settled: rupees(s.settled), pending: rupees(s.pending) };
  return { rows, totals };
}

/** RFC 4180 CSV. Cells that a spreadsheet would run as a formula are prefixed with '. */
export function toCsv(rows: readonly ReportRow[]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) && !/^-\d/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [COLUMNS.join(','), ...rows.map((row) => COLUMNS.map((c) => cell(row[c])).join(','))].join('\r\n') + '\r\n';
}
