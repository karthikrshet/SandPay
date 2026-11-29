import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { commandHash, hashMatches, requestHash, responseHash } from './hash.ts';

const sha512 = (s: string) => createHash('sha512').update(s).digest('hex');
const fields = { key: 'sp_test_key', txnid: 'TXN1', amount: '10.00', productinfo: 'Book', firstname: 'Karthik', email: 'k@example.com', udf1: 'u1' };

describe('PayU hashes', () => {
  it('builds the request hash with five empty fields before the salt', () => {
    expect(requestHash(fields, 'salt')).toBe(sha512('sp_test_key|TXN1|10.00|Book|Karthik|k@example.com|u1||||||||||salt'));
  });

  it('builds the reverse response hash', () => {
    expect(responseHash({ ...fields, status: 'success' }, 'salt')).toBe(sha512('salt|success||||||||||u1|k@example.com|Karthik|Book|10.00|TXN1|sp_test_key'));
  });

  it('builds command hashes and compares case-insensitively', () => {
    const hash = commandHash('k', 'verify_payment', 'TXN1', 's');
    expect(hash).toBe(sha512('k|verify_payment|TXN1|s'));
    expect(hashMatches(hash.toUpperCase(), hash)).toBe(true);
    expect(hashMatches('nope', hash)).toBe(false);
    expect(hashMatches(undefined, hash)).toBe(false);
  });
});
