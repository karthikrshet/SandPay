import { describe, expect, it } from 'vitest';
import { buildTestApp, paymentForm } from './test-helpers.ts';

const form = { 'content-type': 'application/x-www-form-urlencoded' };
const hidden = (html: string) => Object.fromEntries([...html.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
const SI = JSON.stringify({ billingAmount: '999.00', billingCurrency: 'INR', billingCycle: 'MONTHLY', billingInterval: 1, paymentStartDate: '2026-12-01', paymentEndDate: '2027-12-01' });

describe('PayU standing instructions', () => {
  it('registers a mandate, debits it with si_transaction and revokes it', async () => {
    const { app, post, command } = await buildTestApp();
    const opened = await post('/_payment', paymentForm('SI-1', { si: '1', si_details: SI }));
    expect(opened.statusCode).toBe(303);
    const done = await app.inject({ method: 'POST', url: opened.headers.location ?? '', payload: 'method=card&card_type=debit&outcome=success', headers: form });
    const authpayuid = hidden(done.body).mihpayid ?? '';
    expect((await command('check_mandate_status', JSON.stringify({ authPayuId: authpayuid, requestId: 'r1' }))).json()).toMatchObject({ status: 'active', billingAmount: '999.00', billingCycle: 'MONTHLY' });
    const debit = (await command('si_transaction', JSON.stringify({ authpayuid, amount: '499.00', txnid: 'SIDEBIT-1', phone: '9876543210', email: 'a@x.in' }))).json<{ status: number; details: Record<string, { status: string }> }>();
    expect(debit).toMatchObject({ status: 1, details: { 'SIDEBIT-1': { status: 'captured' } } });
    expect((await command('verify_payment', 'SIDEBIT-1')).json()).toMatchObject({ transaction_details: { 'SIDEBIT-1': { status: 'success' } } });
    expect((await command('si_transaction', JSON.stringify({ authpayuid, amount: '1000.00', txnid: 'SIDEBIT-2' }))).json()).toMatchObject({ status: 0 });
    expect((await command('mandate_revoke', JSON.stringify({ authPayuId: authpayuid }))).json()).toMatchObject({ status: 1 });
    expect((await command('si_transaction', JSON.stringify({ authpayuid, amount: '1.00', txnid: 'SIDEBIT-3' }))).json()).toMatchObject({ status: 0, message: /revoked/ });
    expect((await app.inject(opened.headers.location ?? '')).statusCode).toBe(404);
  });

  it('validates si_details', async () => {
    const { post } = await buildTestApp();
    expect((await post('/_payment', paymentForm('SI-2', { si: '1', si_details: '{"billingAmount":"10.00","billingCycle":"HOURLY"}' }))).statusCode).toBe(400);
  });
});

describe('PayU invoices', () => {
  it('creates, pays and verifies an invoice; expires another', async () => {
    const { app, command } = await buildTestApp();
    const invoice = (await command('create_invoice', JSON.stringify({ amount: '250.00', txnid: 'INV-1', productinfo: 'Workshop', firstname: 'Asha', email: 'a@x.in', phone: '9876543210', validation_period: 7, send_email_now: '0' }))).json<{ Status: string; URL: string }>();
    expect(invoice.Status).toBe('Success');
    await app.inject({ method: 'POST', url: new URL(invoice.URL).pathname, payload: 'method=upi&outcome=success', headers: form });
    expect((await command('verify_payment', 'INV-1')).json()).toMatchObject({ transaction_details: { 'INV-1': { status: 'success', amt: '250.00' } } });
    expect((await command('expire_invoice', 'INV-1')).json()).toMatchObject({ status: 0 });
    const other = (await command('create_invoice', JSON.stringify({ amount: '10.00', txnid: 'INV-2', productinfo: 'x', firstname: 'A', email: 'a@x.in', phone: '9876543210' }))).json<{ URL: string }>();
    expect((await command('expire_invoice', 'INV-2')).json()).toMatchObject({ status: 1 });
    expect((await app.inject(new URL(other.URL).pathname)).statusCode).toBe(404);
  });
});
