import { describe, expect, it } from 'vitest';
import { normalizeCashfree, normalizeCcavenue, normalizePaytm, normalizePayu, normalizePhonePe, normalizeRazorpay, normalizeRefund } from './normalize.ts';

describe('normalisers', () => {
  it('map every gateway onto one model', () => {
    expect(normalizeRazorpay({ status: 'paid' })).toBe('paid');
    expect(normalizeRazorpay({ status: 'attempted' }, { status: 'failed' })).toBe('failed');
    expect(normalizeRazorpay({ status: 'attempted' }, { status: 'authorized' })).toBe('pending');
    expect(normalizePhonePe('PENDING', 0)).toBe('created');
    expect(normalizePhonePe('PENDING', 1)).toBe('pending');
    expect(normalizeCashfree('ACTIVE', [{ payment_status: 'USER_DROPPED' }])).toBe('failed');
    expect(normalizePayu('Not Found')).toBe('created');
    expect(normalizePaytm('PENDING', '402')).toBe('created');
    expect(normalizePaytm('PENDING', '400')).toBe('pending');
    expect(['Initiated', 'Awaited', 'Successful', 'Shipped', 'Aborted'].map(normalizeCcavenue)).toEqual(['created', 'pending', 'paid', 'paid', 'failed']);
  });

  it('maps refund states', () => {
    expect(['processed', 'COMPLETED', 'SUCCESS', 'TXN_SUCCESS', 'queued', 'CANCELLED'].map(normalizeRefund)).toEqual(['processed', 'processed', 'processed', 'processed', 'pending', 'failed']);
  });
});
