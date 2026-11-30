import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine/index.ts';
import { DEFAULT_GATEWAY, eventGateway, gatewayOf, GATEWAY_LABELS, GATEWAYS, isGatewayId } from './index.ts';

describe('gateways', () => {
  it('lists every gateway with a label', () => {
    expect(GATEWAYS).toHaveLength(15);
    expect(GATEWAYS.slice(0, 5)).toEqual(['razorpay', 'phonepe', 'cashfree', 'payu', 'paytm']);
    expect(new Set(GATEWAYS).size).toBe(GATEWAYS.length);
    for (const id of GATEWAYS) expect(GATEWAY_LABELS[id]).toBeTruthy();
  });

  it('recognises gateway ids', () => {
    expect(isGatewayId('phonepe')).toBe(true);
    expect(isGatewayId('square')).toBe(false);
    expect(isGatewayId(42)).toBe(false);
  });

  it('defaults missing gateways to Razorpay', () => {
    expect(gatewayOf(null)).toBe(DEFAULT_GATEWAY);
    expect(gatewayOf({})).toBe('razorpay');
    expect(gatewayOf({ gateway: 'cashfree' })).toBe('cashfree');
  });

  it('routes events by the order or payment they carry', () => {
    const engine = createEngine();
    const seen: string[] = [];
    engine.subscribe((event) => seen.push(`${event.type}:${eventGateway(event)}`));
    const order = engine.createOrder({ amount: 100, gateway: 'paytm' });
    engine.attemptPayment({ orderId: order.id, method: 'upi', outcome: { kind: 'success' } });
    engine.createOrder({ amount: 100 });
    expect(seen).toContain('order.created:paytm');
    expect(seen).toContain('payment.captured:paytm');
    expect(seen.at(-1)).toBe('order.created:razorpay');
  });
});
