import { describe, expect, it } from 'vitest';
import { normalizeCashfree, normalizeCcavenue, normalizeJuspay, normalizeAirpay, normalizeBilldesk, normalizePaypal, normalizeStripe, normalizePinelabs, normalizeZaakpay, normalizePaytm, normalizePayu, normalizePhonePe, normalizeRazorpay, normalizeRefund } from './normalize.ts';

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
    expect(['NEW', 'PENDING_VBV', 'CHARGED', 'AUTHORIZATION_FAILED', 'JUSPAY_DECLINED'].map(normalizeJuspay)).toEqual(['created', 'pending', 'paid', 'failed', 'failed']);
    expect([normalizeAirpay('200', '1'), normalizeAirpay('401', '1'), normalizeAirpay('211', '1'), normalizeAirpay('211', '')]).toEqual(['paid', 'failed', 'pending', 'created']);
    expect([normalizeStripe('succeeded', false), normalizeStripe('processing', false), normalizeStripe('requires_payment_method', true), normalizeStripe('requires_action', false)]).toEqual(['paid', 'pending', 'failed', 'created']);
    expect([normalizePaypal('COMPLETED', 'COMPLETED'), normalizePaypal('COMPLETED', 'PARTIALLY_REFUNDED'), normalizePaypal('COMPLETED', 'DECLINED'), normalizePaypal('COMPLETED', 'PENDING'), normalizePaypal('PAYER_ACTION_REQUIRED', undefined)]).toEqual(['paid', 'paid', 'failed', 'pending', 'created']);
    expect(['0300', '0399', '0002', undefined].map(normalizeBilldesk)).toEqual(['paid', 'failed', 'pending', 'created']);
    expect(['INITIATED', 'PENDING', 'SUCCESS', 'PARTIALLY_REFUNDED', 'CANCELLED'].map(normalizeZaakpay)).toEqual(['created', 'pending', 'paid', 'paid', 'failed']);
    expect(['CREATED', 'PENDING', 'PROCESSED', 'PARTIALLY_REFUNDED', 'FAILED'].map(normalizePinelabs)).toEqual(['created', 'pending', 'paid', 'paid', 'failed']);
    expect(['Initiated', 'Awaited', 'Successful', 'Shipped', 'Aborted'].map(normalizeCcavenue)).toEqual(['created', 'pending', 'paid', 'paid', 'failed']);
  });

  it('maps refund states', () => {
    expect(['processed', 'COMPLETED', 'SUCCESS', 'TXN_SUCCESS', 'queued', 'CANCELLED'].map(normalizeRefund)).toEqual(['processed', 'processed', 'processed', 'processed', 'pending', 'failed']);
  });
});
