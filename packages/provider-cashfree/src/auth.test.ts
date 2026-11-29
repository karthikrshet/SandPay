import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { authenticate } from './auth.ts';

const demo = DEMO_CREDENTIALS.cashfree;
const headers = (extra: Record<string, string> = {}) => ({ 'x-client-id': demo.id, 'x-client-secret': demo.secret, 'x-api-version': '2023-08-01', ...extra });

describe('Cashfree auth', () => {
  it('accepts the configured app id and secret', () => {
    expect(authenticate(headers(), [demo])).toMatchObject({ ok: true, version: '2023-08-01' });
  });

  it('requires a supported x-api-version', () => {
    const noVersion: Record<string, string> = headers();
    delete noVersion['x-api-version'];
    expect(authenticate(noVersion, [demo])).toMatchObject({ ok: false, error: { message: 'x-api-version missing in request header' } });
    expect(authenticate(headers({ 'x-api-version': '2019-01-01' }), [demo])).toMatchObject({ ok: false });
  });

  it('rejects wrong secrets and unknown apps', () => {
    expect(authenticate(headers({ 'x-client-secret': 'nope' }), [demo])).toMatchObject({ ok: false, error: { status: 401 } });
    expect(authenticate(headers({ 'x-client-id': 'TEST_OTHER' }), [demo])).toMatchObject({ ok: false, error: { type: 'authentication_error' } });
  });
});
