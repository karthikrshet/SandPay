import { describe, expect, it } from 'vitest';
import { fromOrderId, toOrderId, toRefundId, toTransactionId } from './ids.ts';

describe('PhonePe ids', () => {
  it('maps engine ids to PhonePe-style ids and back', () => {
    expect(toOrderId('order_Abc123')).toBe('OMOAbc123');
    expect(fromOrderId('OMOAbc123')).toBe('order_Abc123');
    expect(fromOrderId('XYZ')).toBeNull();
    expect(toTransactionId('pay_Q1')).toBe('OMQ1');
    expect(toRefundId('rfnd_R1')).toBe('OMRR1');
  });
});
