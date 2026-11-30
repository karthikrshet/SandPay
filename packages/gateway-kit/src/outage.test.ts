import { NO_API_FAULTS } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { isOutageMode, mergeFaults, OUTAGE_LABELS, OUTAGE_MODES, outageFaults, parseOutages } from './outage.ts';

describe('gateway outages', () => {
  it('turns modes into API faults', () => {
    expect(outageFaults('up')).toEqual(NO_API_FAULTS);
    expect(outageFaults(undefined)).toEqual(NO_API_FAULTS);
    expect(outageFaults('down').serverErrorRate).toBe(1);
    expect(outageFaults('degraded')).toMatchObject({ serverErrorRate: 0.5, delayMs: 2000 });
    for (const mode of OUTAGE_MODES) expect(OUTAGE_LABELS[mode]).toBeTruthy();
  });

  it('merges faults by taking the worse of each', () => {
    expect(mergeFaults({ rateLimitRate: 0.2, serverErrorRate: 0.1, delayMs: 100, resetRate: 0.3 }, outageFaults('degraded'))).toEqual({ rateLimitRate: 0.2, serverErrorRate: 0.5, delayMs: 2100, resetRate: 0.3 });
  });

  it('parses the CLI flag', () => {
    expect(parseOutages('PhonePe=down, cashfree=degraded')).toEqual({ phonepe: 'down', cashfree: 'degraded' });
    expect(() => parseOutages('phonepe=broken')).toThrow(/gateway=up\|degraded\|down/);
    expect(isOutageMode('down')).toBe(true);
  });
});
