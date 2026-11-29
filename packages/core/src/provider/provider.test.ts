import { describe, expect, it } from 'vitest';
import { createRandom } from '../random/index.ts';
import { NO_API_FAULTS, pickApiFault } from './index.ts';

describe('API faults', () => {
  it('never faults with the defaults', () => {
    const random = createRandom('none');
    for (let i = 0; i < 100; i++) expect(pickApiFault(NO_API_FAULTS, random)).toBeNull();
  });

  it('always picks a certain fault', () => {
    const random = createRandom('all');
    expect(pickApiFault({ ...NO_API_FAULTS, resetRate: 1 }, random)).toBe('reset');
    expect(pickApiFault({ ...NO_API_FAULTS, rateLimitRate: 1 }, random)).toBe('rate_limit');
    expect(pickApiFault({ ...NO_API_FAULTS, serverErrorRate: 1 }, random)).toBe('server_error');
  });

  it('checks connection resets before HTTP errors', () => {
    expect(pickApiFault({ rateLimitRate: 1, serverErrorRate: 1, delayMs: 0, resetRate: 1 }, createRandom('order'))).toBe('reset');
  });
});
