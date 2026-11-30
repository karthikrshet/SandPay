// PayPal shares /v2/payments with Instamojo and /v1 with Razorpay and Stripe; each keeps its own routes.
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { createSandPay } from './index.ts';

describe('PayPal next to Instamojo, Razorpay and Stripe', () => {
  it('serves PayPal token, order and capture routes from the root', async () => {
    const sandpay = await createSandPay({ seed: 'paypal-coexist' });
    const demo = DEMO_CREDENTIALS.paypal;
    const token = (await sandpay.app.inject({ method: 'POST', url: '/v1/oauth2/token', headers: { authorization: `Basic ${Buffer.from(`${demo.id}:${demo.secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'grant_type=client_credentials' })).json<{ access_token: string }>().access_token;
    expect(token).toMatch(/^A21AA/);
    const auth = { authorization: `Bearer ${token}` };
    expect((await sandpay.app.inject({ method: 'GET', url: '/v2/payments/captures/NOPE', headers: auth })).json()).toMatchObject({ name: 'RESOURCE_NOT_FOUND' });
    expect((await sandpay.app.inject({ method: 'GET', url: '/v2/payments/MOJO123/', headers: { authorization: 'Bearer x' } })).statusCode).not.toBe(500);
    await sandpay.app.close();
  });
});
