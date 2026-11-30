import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { apiHash, hashMatches, requestHash, responseHash } from './hash.ts';

const sha512 = (s: string) => createHash('sha512').update(s).digest('hex');
const f = { key: 'K', txnid: 'T1', amount: '10.00', productinfo: 'P', firstname: 'F', email: 'e@x.in', udf1: 'u1', udf10: 'u10' };

describe('Easebuzz hashes', () => {
  it('builds the request hash with ten udf fields', () => {
    expect(requestHash(f, 'S')).toBe(sha512('K|T1|10.00|P|F|e@x.in|u1|||||||||u10|S'));
  });

  it('builds the reverse response hash', () => {
    expect(responseHash({ ...f, status: 'success' }, 'S')).toBe(sha512('S|success|u10|||||||||u1|e@x.in|F|P|10.00|T1|K'));
  });

  it('builds API hashes and compares safely', () => {
    expect(apiHash(['K', 'T1'], 'S')).toBe(sha512('K|T1|S'));
    expect(hashMatches(apiHash(['a'], 'b').toUpperCase(), apiHash(['a'], 'b'))).toBe(true);
    expect(hashMatches(undefined, 'x')).toBe(false);
  });
});
