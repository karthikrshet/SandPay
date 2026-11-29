import { describe, expect, it } from 'vitest';
import { appForVpa, isValidVpa, maskVpa, parseVpa } from './vpa.ts';

describe('VPA', () => {
  it('parses and normalizes valid addresses', () => {
    expect(parseVpa(' Karthik.Shet@OkHdfcBank ')).toEqual({ username: 'karthik.shet', handle: 'okhdfcbank', normalized: 'karthik.shet@okhdfcbank' });
    expect(isValidVpa('9876543210@ybl')).toBe(true);
    expect(isValidVpa('success@sandpay')).toBe(true);
  });

  it('rejects malformed addresses', () => {
    for (const bad of ['', 'nohandle', 'a@ybl', '@ybl', 'name@', 'name@1bank', 'na me@ybl', 'name@ybl@x', '.name@ybl']) {
      expect(isValidVpa(bad)).toBe(false);
    }
  });

  it('masks the username for logs', () => {
    expect(maskVpa('karthik@ybl')).toBe('ka*****@ybl');
    expect(maskVpa('ab@ybl')).toBe('ab****@ybl');
    expect(maskVpa('not a vpa')).toBe('****');
  });

  it('names the app behind known handles', () => {
    expect(appForVpa('x1@ybl')).toBe('PhonePe');
    expect(appForVpa('x1@okicici')).toBe('Google Pay');
    expect(appForVpa('x1@unknownbank')).toBeNull();
  });
});
