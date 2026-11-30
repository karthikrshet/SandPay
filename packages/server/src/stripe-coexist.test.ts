// Stripe and Razorpay both serve /v1; the Authorization header decides which one answers.
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { DEMO_KEY } from './config.ts';
import { createSandPay } from './index.ts';

describe('shared /v1 prefix', () => {
  it('routes sk_test_ keys to Stripe and rzp_test_ keys to Razorpay', async () => {
    const sandpay = await createSandPay({ seed: 'coexist' });
    const stripe = await sandpay.app.inject({ method: 'POST', url: '/v1/refunds', headers: { authorization: `Bearer ${DEMO_CREDENTIALS.stripe.id}`, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'payment_intent=pi_missing' });
    expect(stripe.json()).toMatchObject({ error: { code: 'resource_missing', param: 'payment_intent' } });
    const razorpay = await sandpay.app.inject({ method: 'GET', url: '/v1/refunds', headers: { authorization: `Basic ${Buffer.from(`${DEMO_KEY.keyId}:${DEMO_KEY.keySecret}`).toString('base64')}` } });
    expect(razorpay.json()).toMatchObject({ entity: 'collection' });
    await sandpay.app.close();
  });
});
