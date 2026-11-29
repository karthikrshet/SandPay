import { describe, expect, it } from 'vitest';
import { firstIssue, payRequest, refundRequest, tokenForm } from './schemas.ts';

describe('PhonePe request schemas', () => {
  it('accepts a Standard Checkout pay request', () => {
    const body = { merchantOrderId: 'MO-1', amount: 1000, paymentFlow: { type: 'PG_CHECKOUT', merchantUrls: { redirectUrl: 'http://localhost:3000/done' } }, metaInfo: { udf1: 'a' } };
    expect(payRequest.parse(body).amount).toBe(1000);
  });

  it('rejects bad ids, small amounts, other flows and bad udf keys', () => {
    const base = { merchantOrderId: 'MO-1', amount: 1000, paymentFlow: { type: 'PG_CHECKOUT' } };
    for (const bad of [{ ...base, merchantOrderId: 'has space' }, { ...base, amount: 99 }, { ...base, amount: 10.5 }, { ...base, paymentFlow: { type: 'SUBSCRIPTION' } }, { ...base, metaInfo: { extra: 'x' } }]) {
      expect(payRequest.safeParse(bad).success).toBe(false);
    }
    const result = payRequest.safeParse({ ...base, amount: 1 });
    expect(result.success ? '' : firstIssue(result.error)).toBe('amount: amount must be at least 100 paise');
  });

  it('validates token forms and refunds', () => {
    expect(tokenForm.parse({ client_id: 'a', client_secret: 'b', client_version: 1, grant_type: 'client_credentials' }).client_version).toBe('1');
    expect(tokenForm.safeParse({ client_id: 'a', client_secret: 'b', client_version: '1', grant_type: 'password' }).success).toBe(false);
    expect(refundRequest.safeParse({ merchantRefundId: 'R1', originalMerchantOrderId: 'MO-1', amount: 100 }).success).toBe(true);
  });
});
