import { EngineError } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { authFailed, toCashfreeError } from './errors.ts';

describe('Cashfree errors', () => {
  it('uses the message/code/type envelope', () => {
    expect(authFailed().toJSON()).toEqual({ message: 'authentication Failed', code: 'request_failed', type: 'authentication_error' });
  });

  it('maps engine errors and hides internal ones', () => {
    expect(toCashfreeError(new EngineError('refund_exceeds_payment', 'x'))).toMatchObject({ status: 400, code: 'refund_amount_invalid' });
    expect(toCashfreeError(new Error('secret'))).toMatchObject({ status: 500, type: 'api_error', message: 'internal Server Error' });
  });
});
