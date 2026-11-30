import { describe, expect, it } from 'vitest';
import { GATEWAY_BASES, sandpayUrl, sandpayUrls, stripeOptions } from './gateways.ts';

describe('gateway base URLs', () => {
  it('appends each SDK base path', () => {
    expect(sandpayUrl('cashfree', 'http://localhost:4010/')).toBe('http://localhost:4010/pg');
    expect(sandpayUrl('phonepe', 'http://localhost:4010')).toBe('http://localhost:4010/apis/pg-sandbox');
    expect(Object.keys(sandpayUrls('http://localhost:4010'))).toEqual(Object.keys(GATEWAY_BASES));
    expect(() => sandpayUrl('payu', 'ftp://x')).toThrow(TypeError);
  });

  it('builds stripe-node host options', () => {
    expect(stripeOptions('http://localhost:4010')).toEqual({ host: 'localhost', port: 4010, protocol: 'http' });
    expect(stripeOptions('https://sandpay.example.dev')).toEqual({ host: 'sandpay.example.dev', port: 443, protocol: 'https' });
  });

  it('matches the paths the server mounts', async () => {
    const { createSandPay } = await import('@sandpay/server');
    const sandpay = await createSandPay({ seed: 'shim-urls' });
    const urls = sandpayUrls('http://localhost');
    const probes: [string, string][] = [
      [`${new URL(urls.cashfree).pathname}/orders/none`, 'cashfree'],
      [`${new URL(urls.juspay).pathname}/orders/none`, 'juspay'],
      [`${new URL(urls.stripe).pathname}/v1/payment_intents/pi_x`, 'stripe'],
    ];
    for (const [path] of probes) expect((await sandpay.app.inject({ method: 'GET', url: path })).statusCode).not.toBe(404);
    await sandpay.app.close();
  });
});
