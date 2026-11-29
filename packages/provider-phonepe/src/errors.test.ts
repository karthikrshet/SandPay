import { EngineError } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { badRequest, fromEngineError, toPhonePeError, unauthorized } from './errors.ts';

describe('PhonePe errors', () => {
  it('serialises the PhonePe envelope', () => {
    expect(badRequest('amount is required').toJSON()).toEqual({ success: false, code: 'BAD_REQUEST', message: 'amount is required', data: {} });
    expect(unauthorized().status).toBe(401);
  });

  it('maps engine errors to PhonePe codes', () => {
    expect(fromEngineError(new EngineError('refund_exceeds_payment', 'too much'))).toMatchObject({ status: 400, code: 'REFUND_AMOUNT_EXCEEDED' });
    expect(fromEngineError(new EngineError('invalid_amount', 'bad'))).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
  });

  it('turns unknown errors into a 500 without leaking details', () => {
    const error = toPhonePeError(new Error('database password is hunter2'));
    expect(error.status).toBe(500);
    expect(JSON.stringify(error)).not.toContain('hunter2');
  });
});
