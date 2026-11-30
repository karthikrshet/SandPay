import { describe, expect, it } from 'vitest';
import { stripeSignature, verifyStripeSignature } from './signature.ts';

describe('Stripe-Signature', () => {
  it('signs and verifies within the tolerance', () => {
    const header = stripeSignature('{"id":"evt_1"}', 'whsec_x', 1_000);
    expect(header).toMatch(/^t=1000,v1=[0-9a-f]{64}$/);
    expect(verifyStripeSignature(header, '{"id":"evt_1"}', 'whsec_x', 1_100)).toBe(true);
    expect(verifyStripeSignature(header, '{"id":"evt_1"}', 'whsec_x', 2_000)).toBe(false);
    expect(verifyStripeSignature(header, '{"id":"evt_2"}', 'whsec_x', 1_000)).toBe(false);
  });
});
