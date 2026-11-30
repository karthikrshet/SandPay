import { describe, expect, it } from 'vitest';
import { buildTestApp, DEMO } from './test-helpers.ts';

interface Intent { id: string; status: string; client_secret: string; next_action: { redirect_to_url: { url: string } } | null }
interface Session { id: string; url: string; payment_intent: string; status: string }

describe('Stripe auth', () => {
  it('needs a known test key and refuses live keys', async () => {
    const { app } = await buildTestApp();
    expect((await app.inject({ method: 'GET', url: '/stripe/v1/payment_intents/pi_x' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/stripe/v1/payment_intents/pi_x', headers: { authorization: 'Bearer sk_live_abc' } })).json()).toMatchObject({ error: { message: /never accepts live keys/ } });
    expect((await app.inject({ method: 'GET', url: '/stripe/v1/payment_intents/pi_x', headers: { authorization: `Basic ${Buffer.from(`${DEMO.id}:`).toString('base64')}` } })).statusCode).toBe(404);
  });
});

describe('Stripe PaymentIntents', () => {
  it('confirms with a redirect and returns to return_url', async () => {
    const { stripe, pay } = await buildTestApp();
    const created = (await stripe('POST', '/payment_intents', { amount: '2000', currency: 'usd', 'payment_method_types[]': 'card', 'metadata[order_id]': 'A-1' })).json<Intent>();
    expect(created).toMatchObject({ status: 'requires_payment_method', metadata: { order_id: 'A-1' }, currency: 'usd' });
    const confirmed = (await stripe('POST', `/payment_intents/${created.id}/confirm`, { return_url: 'http://localhost:3000/done' })).json<Intent>();
    expect(confirmed.status).toBe('requires_action');
    const done = await pay(confirmed.next_action?.redirect_to_url.url ?? '', { method: 'card', outcome: 'success' });
    const back = new URL(done.headers.location ?? '');
    expect(Object.fromEntries(back.searchParams)).toEqual({ payment_intent: created.id, payment_intent_client_secret: created.client_secret, redirect_status: 'succeeded' });
    expect((await stripe('GET', `/payment_intents/${created.id}`)).json()).toMatchObject({ status: 'succeeded', amount_received: 2000 });
    expect((await stripe('POST', `/payment_intents/${created.id}/cancel`, {})).json()).toMatchObject({ error: { code: 'payment_intent_unexpected_state' } });
  });

  it('validates params Stripe-style and replays idempotent requests', async () => {
    const { stripe } = await buildTestApp();
    expect((await stripe('POST', '/payment_intents', { currency: 'usd' })).json()).toMatchObject({ error: { code: 'parameter_missing', param: 'amount' } });
    expect((await stripe('POST', '/payment_intents', { amount: '10', currency: 'usd' })).json()).toMatchObject({ error: { code: 'amount_too_small' } });
    const first = await stripe('POST', '/payment_intents', { amount: '500', currency: 'inr' }, { 'idempotency-key': 'k1' });
    const again = await stripe('POST', '/payment_intents', { amount: '500', currency: 'inr' }, { 'idempotency-key': 'k1' });
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.json<Intent>().id).toBe(first.json<Intent>().id);
  });
});

describe('Stripe Checkout Sessions and refunds', () => {
  it('pays a session, redirects to success_url, then refunds', async () => {
    const { stripe, pay, engine } = await buildTestApp();
    const session = (await stripe('POST', '/checkout/sessions', { mode: 'payment', success_url: 'http://localhost:3000/ok?session_id={CHECKOUT_SESSION_ID}', cancel_url: 'http://localhost:3000/cancel', client_reference_id: 'cart-9', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '1500', 'line_items[0][price_data][product_data][name]': 'Course', 'line_items[0][quantity]': '2' })).json<Session & { amount_total: number }>();
    expect(session).toMatchObject({ status: 'open', amount_total: 3000, url: `http://localhost:4010/_sandpay/pay/stripe/${session.id}` });
    const done = await pay(session.url, { method: 'card', outcome: 'success' });
    expect(done.headers.location).toBe(`http://localhost:3000/ok?session_id=${session.id}`);
    expect((await stripe('GET', `/checkout/sessions/${session.id}`)).json()).toMatchObject({ status: 'complete', payment_status: 'paid', url: null });
    const refund = (await stripe('POST', '/refunds', { payment_intent: session.payment_intent, amount: '1000', reason: 'requested_by_customer' })).json<{ id: string; status: string }>();
    expect(refund.status).toBe('pending');
    engine.advanceTime(5_000);
    expect((await stripe('GET', `/refunds/${refund.id}`)).json()).toMatchObject({ status: 'succeeded', amount: 1000 });
    expect((await stripe('POST', '/refunds', { payment_intent: session.payment_intent, amount: '5000' })).json()).toMatchObject({ error: { code: 'amount_too_large' } });
  });

  it('sends failed session payments to cancel_url and rejects Price ids', async () => {
    const { stripe, pay } = await buildTestApp();
    expect((await stripe('POST', '/checkout/sessions', { mode: 'payment', success_url: 'http://x.in', 'line_items[0][price]': 'price_1', 'line_items[0][quantity]': '1' })).json()).toMatchObject({ error: { param: 'line_items[0][price]' } });
    const session = (await stripe('POST', '/checkout/sessions', { mode: 'payment', success_url: 'http://localhost:3000/ok', cancel_url: 'http://localhost:3000/cancel', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '900' })).json<Session>();
    expect((await pay(session.url, { method: 'card', outcome: 'insufficient_funds' })).headers.location).toBe('http://localhost:3000/cancel');
  });
});

describe('Stripe on the shared /v1 prefix', () => {
  it('serves /v1 only to Stripe-keyed requests', async () => {
    const { stripe, app } = await buildTestApp('/v1');
    expect((await stripe('POST', '/payment_intents', { amount: '700', currency: 'usd' })).json()).toMatchObject({ object: 'payment_intent' });
    expect((await app.inject({ method: 'POST', url: '/v1/payment_intents', headers: { authorization: `Basic ${Buffer.from('rzp_test_x:y').toString('base64')}` } })).statusCode).toBe(404);
  });
});
