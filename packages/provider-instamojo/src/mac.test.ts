import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookMac, webhookMac } from './mac.ts';

describe('Instamojo webhook MAC', () => {
  it('signs values sorted by key, case-insensitively, without mac', () => {
    const fields = { status: 'Credit', Amount: '10.00', buyer: 'a@b.in', mac: 'ignored' };
    expect(webhookMac(fields, 'salt')).toBe(createHmac('sha1', 'salt').update('10.00|a@b.in|Credit').digest('hex'));
  });

  it('verifies and rejects tampering', () => {
    const fields = { amount: '10.00', status: 'Credit' };
    const signed = { ...fields, mac: webhookMac(fields, 's') };
    expect(verifyWebhookMac(signed, 's')).toBe(true);
    expect(verifyWebhookMac({ ...signed, amount: '1.00' }, 's')).toBe(false);
    expect(verifyWebhookMac(fields, 's')).toBe(false);
  });
});
