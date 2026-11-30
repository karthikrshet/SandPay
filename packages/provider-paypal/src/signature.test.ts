import { describe, expect, it } from 'vitest';
import { paypalId } from './ids.ts';
import { transmissionMessage, transmissionSignature, verifyTransmission } from './signature.ts';

describe('PayPal ids and transmission signatures', () => {
  it('derives stable 17-character ids', () => {
    expect(paypalId('x')).toMatch(/^[0-9A-Y]{17}$/);
    expect(paypalId('x')).toBe(paypalId('x'));
  });
  it('signs id|time|webhook|crc32 and verifies it', () => {
    expect(transmissionMessage('t1', '2026-11-30T00:00:00Z', 'WH', 'hello')).toBe('t1|2026-11-30T00:00:00Z|WH|907060870');
    const signature = transmissionSignature('t1', 'now', 'WH', '{}', 's');
    expect(verifyTransmission({ transmissionId: 't1', time: 'now', webhookId: 'WH', body: '{}', signature }, 's')).toBe(true);
    expect(verifyTransmission({ transmissionId: 't1', time: 'now', webhookId: 'WH', body: '{ }', signature }, 's')).toBe(false);
  });
});
