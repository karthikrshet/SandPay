import { describe, expect, it } from 'vitest';
import { metadataOf, nestForm } from './form.ts';

describe('Stripe form bodies', () => {
  it('nests bracket keys into objects and arrays', () => {
    expect(nestForm({ amount: '2000', 'metadata[order]': 'A1', 'payment_method_types[]': ['card', 'upi'], 'line_items[0][price_data][unit_amount]': '500', 'line_items[0][quantity]': '2' })).toEqual({
      amount: '2000',
      metadata: { order: 'A1' },
      payment_method_types: ['card', 'upi'],
      line_items: [{ price_data: { unit_amount: '500' }, quantity: '2' }],
    });
  });
  it('drops prototype keys and checks metadata limits', () => {
    expect(nestForm({ '__proto__[x]': '1', 'metadata[constructor]': '2' })).toEqual({});
    expect(metadataOf({ a: '1' })).toEqual({ a: '1' });
    expect(metadataOf({ ['k'.repeat(41)]: '1' })).toMatch(/40 characters/);
  });
});
