import { describe, expect, it } from 'vitest';
import { autoPostPage, escapeHtml, HOSTED_PAGE_CSP, isSafeRedirectUrl } from './html.ts';

describe('html helpers', () => {
  it('escapes markup and quotes', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  });

  it('allows only http(s) redirect targets', () => {
    expect(isSafeRedirectUrl('http://localhost:3000/ok')).toBe(true);
    expect(isSafeRedirectUrl('https://shop.test/return?x=1')).toBe(true);
    expect(isSafeRedirectUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeRedirectUrl('data:text/html,hi')).toBe(false);
    expect(isSafeRedirectUrl('/relative')).toBe(false);
  });

  it('renders an auto-posting form with escaped fields and no inline script', () => {
    const html = autoPostPage('http://localhost:3000/payu/success', { status: 'success', note: '"><script>' });
    expect(html).toContain('action="http://localhost:3000/payu/success"');
    expect(html).toContain('value="&quot;&gt;&lt;script&gt;"');
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
    expect(html).toContain('<script src="/_sandpay/pay/assets/autopost.js"></script>');
  });

  it('refuses to post to unsafe URLs', () => {
    expect(() => autoPostPage('javascript:alert(1)', {})).toThrow(/http/);
  });

  it('keeps the hosted-page CSP free of inline scripts', () => {
    expect(HOSTED_PAGE_CSP).toContain("script-src 'self'");
    expect(HOSTED_PAGE_CSP).not.toContain('unsafe-inline');
    expect(HOSTED_PAGE_CSP).toContain("frame-ancestors 'none'");
  });
});
