// @vitest-environment happy-dom
// @vitest-environment-options { "url": "http://127.0.0.1:4010/" }
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';
import { GatewayBadge } from './components/ui.tsx';
import { navigate } from './router.tsx';

const SESSION = { csrf: 'csrf-1', accountId: 'acc', keys: [], time: 1, autoCapture: true, eventCount: 0 };
const ORDER = { id: 'order_1', amount: 49900, amount_paid: 0, amount_due: 49900, currency: 'INR', receipt: 'MO-1', reference: 'MO-1', status: 'attempted', attempts: 1, notes: [], created_at: 1, gateway: 'phonepe', chaos: null };
const PENDING = { id: 'pay_1', amount: 49900, currency: 'INR', status: 'created', order_id: 'order_1', method: 'upi', captured: false, amount_refunded: 0, refund_status: null, fee: null, tax: null, email: null, contact: null, error_code: null, error_description: null, error_reason: null, created_at: 1, gateway: 'phonepe', upi_flow: 'collect', provider: null, emi_months: null };
const PRESETS = [{ id: 'status_timeout', label: 'Status API times out', effect: 'Status checks hang, then 504.' }];

function mockApi(routes: Record<string, unknown>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init && { init }) });
    const path = url.replace('/_sandpay/api', '').split('?')[0] ?? '';
    const body = routes[`${init?.method ?? 'GET'} ${path}`] ?? routes[path];
    return Promise.resolve(new Response(JSON.stringify(body ?? { error: { description: 'no mock' } }), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } }));
  });
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('multi-gateway dashboard', () => {
  it('names gateways with coloured chips', () => {
    render(<GatewayBadge gateway="cashfree" />);
    expect(screen.getByText('Cashfree').className).toContain('text-gw-cashfree');
    render(<GatewayBadge gateway={undefined} />);
    expect(screen.getByText('Razorpay')).toBeTruthy();
  });

  it('shows each gateway with its base URL and demo credentials', async () => {
    mockApi({ '/session': SESSION, '/gateways': { items: [{ id: 'cashfree', label: 'Cashfree', basePath: '/pg', orders: 2, payments: 1 }] } });
    navigate('/gateways');
    render(<App />);
    await waitFor(() => expect(screen.getByText('http://127.0.0.1:4010/pg')).toBeTruthy());
    expect(screen.getByText('TEST_SANDPAY_APP_ID')).toBeTruthy();
    expect(screen.getByText('2 orders · 1 payments')).toBeTruthy();
  });

  it('takes a gateway down from its card', async () => {
    const calls = mockApi({ '/session': SESSION, '/gateways': { items: [{ id: 'phonepe', label: 'PhonePe', basePath: '/apis/pg-sandbox', status: 'up', orders: 0, payments: 0 }] }, 'PUT /gateways/phonepe/outage': { id: 'phonepe', status: 'down' } });
    navigate('/gateways');
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText('Down')).toBeTruthy());
    fireEvent.click(screen.getByLabelText('Down'));
    await waitFor(() => expect(calls.find((c) => c.init?.method === 'PUT')?.init?.body).toBe(JSON.stringify({ mode: 'down' })));
  });

  it('filters orders by gateway', async () => {
    const calls = mockApi({ '/session': SESSION, '/orders': { items: [ORDER] } });
    navigate('/orders');
    render(<App />);
    await waitFor(() => expect(screen.getByText('PhonePe')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Gateway'), { target: { value: 'paytm' } });
    await waitFor(() => expect(calls.some((c) => c.url.includes('gateway=paytm'))).toBe(true));
  });

  it('sets a chaos preset and resolves a pending payment from the order page', async () => {
    const calls = mockApi({
      '/session': SESSION,
      '/orders/order_1': { order: ORDER, payments: [PENDING], refunds: [], events: [] },
      '/chaos/presets': { items: PRESETS },
      'PUT /orders/order_1/chaos': { order: { ...ORDER, chaos: 'status_timeout' } },
      'POST /payments/pay_1/resolve': { payment: { ...PENDING, status: 'captured' } },
    });
    navigate('/orders/order_1');
    render(<App />);
    await waitFor(() => expect(screen.getByText('Status API times out')).toBeTruthy());
    expect(screen.getByText('collect')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Failure mode for this order'), { target: { value: 'status_timeout' } });
    await waitFor(() => expect(calls.find((c) => c.init?.method === 'PUT')?.init?.body).toBe(JSON.stringify({ preset: 'status_timeout' })));
    fireEvent.click(screen.getByText('Bank says yes'));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/resolve'))?.init?.body).toBe(JSON.stringify({ outcome: 'success' })));
  });

  it('turns the payment simulator on', async () => {
    const calls = mockApi({ '/session': SESSION, '/simulator': { odds: null }, '/webhooks/targets': { items: [], events: [] }, '/webhooks/faults': { duplicateRate: 0, outOfOrderRate: 0, delayMs: 0, unsignedRate: 0 }, '/api-faults': { rateLimitRate: 0, serverErrorRate: 0, resetRate: 0, delayMs: 0 }, 'PUT /simulator': { odds: { success: 0.8, pending: 0.1, failure: 0.1 } } });
    navigate('/settings');
    render(<App />);
    await waitFor(() => expect(screen.getByText('Off: payments always succeed')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Connection resets')).toBeTruthy());
    fireEvent.click(screen.getByText('Turn on with these odds'));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/simulator') && c.init?.method === 'PUT')).toBeTruthy());
  });
});
