import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, generateSignature, paramsString, verifySignature } from './checksum.ts';

const KEY = 'SandPayPaytmKey1';

describe('Paytm checksums', () => {
  it('round-trips AES-128-CBC with the fixed IV', () => {
    expect(decrypt(encrypt('hello|world', KEY), KEY)).toBe('hello|world');
    expect(() => encrypt('x', 'short')).toThrow(/16 bytes/);
  });

  it('signs strings as sha256(data|salt)+salt, encrypted', () => {
    const signature = generateSignature('{"mid":"M1"}', KEY, 'abcd');
    const sha = createHash('sha256').update('{"mid":"M1"}|abcd').digest('hex');
    expect(decrypt(signature, KEY)).toBe(`${sha}abcd`);
    expect(verifySignature('{"mid":"M1"}', KEY, signature)).toBe(true);
    expect(verifySignature('{"mid":"M2"}', KEY, signature)).toBe(false);
  });

  it('signs params as sorted values joined by pipes, ignoring CHECKSUMHASH and nulls', () => {
    expect(paramsString({ b: '2', a: '1', CHECKSUMHASH: 'x', c: null, d: 'NULL' })).toBe('1|2||');
    const params = { ORDERID: 'O1', MID: 'M1', TXNAMOUNT: '1.00' };
    const signature = generateSignature(params, KEY);
    expect(verifySignature({ ...params, CHECKSUMHASH: signature }, KEY, signature)).toBe(true);
    expect(verifySignature({ ...params, TXNAMOUNT: '2.00' }, KEY, signature)).toBe(false);
  });

  it('uses a random salt each time and rejects garbage', () => {
    expect(generateSignature('x', KEY)).not.toBe(generateSignature('x', KEY));
    expect(verifySignature('x', KEY, 'not-base64-aes')).toBe(false);
    expect(verifySignature('x', KEY, undefined)).toBe(false);
  });
});
