import { createCipheriv, createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, fromParams, toParams, tryDecrypt } from './crypto.ts';

const KEY = 'SANDPAYCCAVENUEWORKINGKEY0000001';

describe('CCAvenue crypto', () => {
  it('matches AES-128-CBC with an MD5 key and the 0..15 IV', () => {
    const cipher = createCipheriv('aes-128-cbc', createHash('md5').update(KEY).digest(), Buffer.from([...Array(16).keys()]));
    const expected = Buffer.concat([cipher.update('order_id=1&amount=10.00'), cipher.final()]).toString('hex');
    expect(encrypt('order_id=1&amount=10.00', KEY)).toBe(expected);
  });

  it('round-trips and rejects tampering or the wrong key', () => {
    const hex = encrypt('a=1', KEY);
    expect(decrypt(hex, KEY)).toBe('a=1');
    expect(tryDecrypt(hex, 'OTHERKEY')).toBeNull();
    expect(tryDecrypt(`${hex.slice(0, -2)}00`, KEY)).toBeNull();
    expect(tryDecrypt('zz', KEY)).toBeNull();
    expect(tryDecrypt(undefined, KEY)).toBeNull();
  });

  it('encodes merchant data as URL params', () => {
    expect(fromParams(toParams({ order_id: 'A&B', amount: '1.00' }))).toEqual({ order_id: 'A&B', amount: '1.00' });
  });
});
