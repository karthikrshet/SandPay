import { describe, expect, it } from 'vitest';
import { qrMatrix, qrSvg } from './qr.ts';

describe('UPI QR codes', () => {
  it('produces a square matrix with finder patterns in three corners', () => {
    const matrix = qrMatrix('upi://pay?pa=merchant%40sandpay&am=1.00&cu=INR');
    const size = matrix.length;
    expect(size).toBeGreaterThanOrEqual(21);
    for (const row of matrix) expect(row).toHaveLength(size);
    // Top-left, top-right and bottom-left finder patterns start with a dark corner.
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[0]?.[size - 1]).toBe(true);
    expect(matrix[size - 1]?.[0]).toBe(true);
    expect(matrix[size - 1]?.[size - 1]).toBe(false);
  });

  it('renders a CSP-friendly SVG with a quiet zone and an escaped label', () => {
    const svg = qrSvg('hello', { margin: 4, label: 'Scan <me>' });
    const size = qrMatrix('hello').length + 8;
    expect(svg).toContain(`viewBox="0 0 ${size} ${size}"`);
    expect(svg).toContain('aria-label="Scan me"');
    expect(svg).not.toContain('style=');
    expect(svg).toMatch(/<path class="sp-qr-fg" fill="#072654" d="M4 4h1v1h-1z/);
  });
});
