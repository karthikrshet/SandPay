import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { checkClient, createTokenStore, TOKEN_TTL_SECONDS } from './auth.ts';

const demo = DEMO_CREDENTIALS.phonepe;

describe('PhonePe auth', () => {
  it('issues O-Bearer tokens that verify until they expire', () => {
    const store = createTokenStore();
    const token = store.issue(demo.id, 1000);
    expect(token).toMatchObject({ token_type: 'O-Bearer', expires_at: 1000 + TOKEN_TTL_SECONDS, issued_at: 1000 });
    expect(store.verify(`O-Bearer ${token.access_token}`, 1001)).toBe(demo.id);
    expect(store.verify(`O-Bearer ${token.access_token}`, 1000 + TOKEN_TTL_SECONDS)).toBeNull();
  });

  it('rejects missing, malformed and unknown tokens', () => {
    const store = createTokenStore();
    const token = store.issue(demo.id, 0);
    expect(store.verify(undefined, 1)).toBeNull();
    expect(store.verify(`Bearer ${token.access_token}`, 1)).toBeNull();
    expect(store.verify('O-Bearer nope', 1)).toBeNull();
    store.clear();
    expect(store.verify(`O-Bearer ${token.access_token}`, 1)).toBeNull();
  });

  it('checks client id, secret and version', () => {
    expect(checkClient([demo], { client_id: demo.id, client_secret: demo.secret, client_version: '1' })).toBe(demo);
    expect(checkClient([demo], { client_id: demo.id, client_secret: 'wrong', client_version: '1' })).toBeNull();
    expect(checkClient([demo], { client_id: demo.id, client_secret: demo.secret, client_version: '2' })).toBeNull();
    expect(checkClient([demo], { client_id: 'other', client_secret: demo.secret, client_version: '1' })).toBeNull();
  });
});
