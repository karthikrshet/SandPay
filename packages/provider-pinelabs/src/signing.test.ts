import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { callbackSignature, verifyWebhook, webhookSignature } from './signing.ts';

describe('Plural signing', () => {
  it('signs webhooks the Standard Webhooks way', () => {
    expect(webhookSignature('msg_1', '1700000000', '{}', 's')).toBe(`v1,${createHmac('sha256', 's').update('msg_1.1700000000.{}').digest('base64')}`);
    const headers = { 'webhook-id': 'msg_1', 'webhook-timestamp': '1700000000', 'webhook-signature': webhookSignature('msg_1', '1700000000', '{}', 's') };
    expect(verifyWebhook(headers, '{}', 's')).toBe(true);
    expect(verifyWebhook(headers, '{"x":1}', 's')).toBe(false);
    expect(verifyWebhook({ ...headers, 'webhook-signature': `v1,old ${headers['webhook-signature']}` }, '{}', 's')).toBe(true);
    expect(verifyWebhook({}, '{}', 's')).toBe(false);
  });

  it('signs callbacks in hex', () => {
    expect(callbackSignature('v1-1', 'PROCESSED', 's')).toBe(createHmac('sha256', 's').update('order_id=v1-1&status=PROCESSED').digest('hex'));
  });
});
