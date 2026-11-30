import { describe, expect, it } from 'vitest';
import { decodeJws, signJws, verifyJws } from './jws.ts';

describe('BillDesk JWS', () => {
  it('signs and verifies HS256 tokens with the client id header', () => {
    const token = signJws({ mercid: 'M', amount: '1.00' }, 'client', 'secret');
    expect(decodeJws(token)).toEqual({ header: { alg: 'HS256', clientid: 'client' }, payload: { mercid: 'M', amount: '1.00' } });
    expect(verifyJws(token, 'secret')).toBe(true);
    expect(verifyJws(token, 'other')).toBe(false);
  });
  it('rejects malformed tokens and alg none', () => {
    expect(decodeJws('a.b')).toBeNull();
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{}').toString('base64url')}.`;
    expect(verifyJws(none, 'secret')).toBe(false);
  });
});
