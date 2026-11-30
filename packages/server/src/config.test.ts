import { AVAILABLE_GATEWAYS } from './gateways.ts';
import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_CONFIG, isLoopbackHost, resolveConfig } from './config.ts';

describe('resolveConfig', () => {
  it('defaults to loopback on port 4010 with the demo key', () => {
    const config = resolveConfig();
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(config.host).toBe('127.0.0.1');
    expect(config.keys[0]?.keyId).toMatch(/^rzp_test_/);
  });

  it('refuses a public host without --allow-public', () => {
    expect(() => resolveConfig({ host: '0.0.0.0' })).toThrow(/binds to 127.0.0.1 only/);
  });

  it('requires a dashboard password for a public host', () => {
    expect(() => resolveConfig({ host: '0.0.0.0', allowPublic: true })).toThrow(/dashboard password/);
    expect(resolveConfig({ host: '0.0.0.0', allowPublic: true, dashboardPassword: 'pw' }).host).toBe('0.0.0.0');
  });

  it('refuses live or foreign keys', () => {
    expect(() => resolveConfig({ keys: [{ keyId: 'rzp_live_ABCDEFGHIJKLMN', keySecret: 's' }] })).toThrow(ConfigError);
    expect(() => resolveConfig({ keys: [] })).toThrow(/at least one/);
    expect(() => resolveConfig({ keys: [{ keyId: 'sp_test_x', keySecret: '' }] })).toThrow(/no secret/);
  });

  it('validates webhook targets and allowed origins', () => {
    expect(() => resolveConfig({ webhooks: [{ url: 'http://169.254.169.254/x', secret: 's' }] })).toThrow(/blocked/);
    expect(() => resolveConfig({ webhooks: [{ url: 'http://localhost:3000/hook', secret: '' }] })).toThrow(/needs a secret/);
    expect(resolveConfig({ webhooks: [{ url: 'http://localhost:3000/hook', secret: 's' }] }).webhooks).toHaveLength(1);
    expect(() => resolveConfig({ allowedOrigins: ['https://shop.test/path'] })).toThrow(/allowed origin/);
  });

  it('validates the port', () => {
    expect(() => resolveConfig({ port: 70000 })).toThrow(/invalid port/);
  });
});

describe('isLoopbackHost', () => {
  it.each(['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]'])('treats %s as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each(['0.0.0.0', '192.168.1.5', '::', 'example.com'])('treats %s as public', (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});

describe('gateway configuration', () => {
  it('enables all five gateways with demo credentials by default', () => {
    const config = resolveConfig();
    expect(config.gateways).toEqual(AVAILABLE_GATEWAYS());
    expect(config.credentials).toEqual({});
    expect(config.odds).toBeNull();
  });

  it('rejects unknown gateways and empty lists', () => {
    expect(() => resolveConfig({ gateways: [] })).toThrow(/at least one gateway/);
    expect(() => resolveConfig({ gateways: ['square' as never] })).toThrow(/unknown gateway "square"/);
  });

  it('refuses live-looking gateway credentials', () => {
    expect(() => resolveConfig({ credentials: { cashfree: [{ id: 'LIVEAPP', secret: 's' }] } })).toThrow(/cashfree/);
    expect(() => resolveConfig({ credentials: { paytm: [{ id: 'SANDPAYTEST1', secret: 'SandPayPaytmKey1' }] } })).not.toThrow();
  });

  it('validates simulator odds and webhook gateways', () => {
    expect(resolveConfig({ odds: { success: 0.9, pending: 0, failure: 0.1 } }).odds).toEqual({ success: 0.9, pending: 0, failure: 0.1 });
    expect(() => resolveConfig({ odds: { success: 0, pending: 0, failure: 0 } })).toThrow(/above 0/);
    expect(() => resolveConfig({ webhooks: [{ url: 'http://localhost:3000/h', secret: 's', gateway: 'square' as never }] })).toThrow(/unknown gateway/);
  });
});
