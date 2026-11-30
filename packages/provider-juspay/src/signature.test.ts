import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { returnSignature, signatureBase, verifyReturnSignature } from './signature.ts';

describe('Juspay return signature', () => {
  it('sorts, encodes twice and excludes the signature fields', () => {
    const base = signatureBase({ status: 'CHARGED', order_id: 'O 1', status_id: '21', signature: 'x', signature_algorithm: 'HMAC-SHA256' });
    expect(base).toBe(encodeURIComponent('order_id=O%201&status=CHARGED&status_id=21'));
    expect(returnSignature({ order_id: 'O 1', status: 'CHARGED', status_id: '21' }, 'k')).toBe(createHmac('sha256', 'k').update(base).digest('base64'));
  });

  it('verifies and rejects tampering', () => {
    const params = { order_id: 'O1', status: 'CHARGED', status_id: '21' };
    const signed = { ...params, signature: returnSignature(params, 'k'), signature_algorithm: 'HMAC-SHA256' };
    expect(verifyReturnSignature(signed, 'k')).toBe(true);
    expect(verifyReturnSignature({ ...signed, status: 'AUTHORIZATION_FAILED' }, 'k')).toBe(false);
    expect(verifyReturnSignature({ ...signed, signature_algorithm: 'MD5' }, 'k')).toBe(false);
  });
});
