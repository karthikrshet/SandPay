import { describe, expect, it } from 'vitest';
import { appIntent, buildUpiIntent, parseUpiIntent } from './intent.ts';

const input = { payeeVpa: 'merchant@sandpay', payeeName: 'Chai & Co', amount: 12_345, reference: 'TXN-1', note: 'Order #42' };

describe('UPI intents', () => {
  it('builds an encoded upi:// link with the amount in rupees', () => {
    expect(buildUpiIntent(input)).toBe('upi://pay?pa=merchant%40sandpay&pn=Chai%20%26%20Co&am=123.45&cu=INR&tr=TXN-1&tn=Order%20%2342');
  });

  it('round-trips through the parser', () => {
    expect(parseUpiIntent(buildUpiIntent(input))).toEqual({ payeeVpa: 'merchant@sandpay', payeeName: 'Chai & Co', amount: 12_345, reference: 'TXN-1', note: 'Order #42' });
  });

  it('refuses bad payees and amounts', () => {
    expect(() => buildUpiIntent({ ...input, payeeVpa: 'nope' })).toThrow(/VPA/);
    expect(() => buildUpiIntent({ ...input, amount: 0 })).toThrow(/positive/);
    expect(() => buildUpiIntent({ ...input, amount: 1.5 })).toThrow(/integer/);
  });

  it('rejects non-UPI links when parsing', () => {
    expect(parseUpiIntent('https://example.com')).toBeNull();
    expect(parseUpiIntent('upi://pay?pa=bad')).toBeNull();
  });

  it('rewrites the scheme for app-specific buttons', () => {
    expect(appIntent('phonepe', 'upi://pay?pa=a1%40b')).toBe('phonepe://pay?pa=a1%40b');
    expect(appIntent('gpay', 'upi://pay?pa=a1%40b')).toBe('tez://upi/pay?pa=a1%40b');
  });
});
