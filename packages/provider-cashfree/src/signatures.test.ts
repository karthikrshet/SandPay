import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature, webhookSignature } from './signatures.ts';

describe('Cashfree webhook signatures', () => {
  it('signs timestamp + body with HMAC-SHA256 in base64', () => {
    const expected = createHmac('sha256', 'secret').update('1700000000000{"a":1}').digest('base64');
    expect(webhookSignature('1700000000000', '{"a":1}', 'secret')).toBe(expected);
  });

  it('verifies signatures and rejects tampering', () => {
    const signature = webhookSignature('1', 'body', 's');
    expect(verifyWebhookSignature(signature, 'body', '1', 's')).toBe(true);
    expect(verifyWebhookSignature(signature, 'body!', '1', 's')).toBe(false);
    expect(verifyWebhookSignature(signature, 'body', '2', 's')).toBe(false);
    expect(verifyWebhookSignature(undefined, 'body', '1', 's')).toBe(false);
  });
});
