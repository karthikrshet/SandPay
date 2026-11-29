import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { renderPayPage, renderResultPage } from './page.ts';

const order = () => createEngine({ seed: 'page' }).createOrder({ amount: 49_900, receipt: 'MO-<1>', gateway: 'phonepe' });

describe('hosted pay page', () => {
  it('shows the amount, gateway, test banner and every method', () => {
    const html = renderPayPage({ gateway: 'phonepe', order: order(), merchantName: 'Chai & Co', action: '/_sandpay/pay/phonepe/tok', reference: 'MO-1' });
    expect(html).toContain('TEST MODE');
    expect(html).toContain('PhonePe sandbox');
    expect(html).toContain('₹499.00');
    expect(html).toContain('Chai &amp; Co');
    for (const method of ['upi', 'card', 'netbanking', 'wallet', 'emi', 'cardless_emi', 'paylater', 'bank_transfer', 'app']) expect(html).toContain(`data-method="${method}"`);
    for (const option of ['ZestMoney', 'LazyPay', 'CRED Pay', 'NEFT', 'RuPay', 'Amazon Pay', 'Punjab National Bank']) expect(html).toContain(option);
    expect(html).toContain('upi://pay?pa=merchant%40sandpay');
    expect(html).toContain('<svg class="sp-qr"');
  });

  it('escapes merchant-supplied values', () => {
    const html = renderPayPage({ gateway: 'cashfree', order: order(), merchantName: '<script>x</script>', action: '/a"b', reference: '"><img src=x>' });
    expect(html).not.toContain('<script>x</script>');
    expect(html).not.toContain('"><img');
    expect(html).toContain('action="/a&quot;b"');
  });

  it('has no inline scripts or styles', () => {
    const html = renderPayPage({ gateway: 'payu', order: order(), merchantName: 'm', action: '/x', reference: 'r' });
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toMatch(/\son[a-z]+="/);
  });

  it('offers the simulator outcome only when odds are configured', () => {
    const base = { gateway: 'paytm' as const, order: order(), merchantName: 'm', action: '/x', reference: 'r' };
    expect(renderPayPage(base)).not.toContain('value="auto"');
    expect(renderPayPage({ ...base, simulator: true })).toContain('value="auto"');
  });

  it('renders result pages with a status class', () => {
    expect(renderResultPage('pending', 'Payment pending', 'wait')).toContain('sp-status-pending');
    expect(renderResultPage('fail', '<b>', 'x')).toContain('&lt;b&gt;');
  });
});
