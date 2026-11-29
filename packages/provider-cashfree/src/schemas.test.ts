import { describe, expect, it } from 'vitest';
import { createOrderRequest, firstIssue, orderPayRequest, refundRequest } from './schemas.ts';

const order = { order_amount: 199.5, order_currency: 'INR', customer_details: { customer_id: 'cust_1', customer_phone: '9876543210' } };

describe('Cashfree schemas', () => {
  it('converts rupee amounts to paise', () => {
    expect(createOrderRequest.parse(order).order_amount).toBe(19_950);
    expect(createOrderRequest.parse({ ...order, order_amount: '10' }).order_amount).toBe(1000);
  });

  it('rejects tiny or over-precise amounts and bad phones', () => {
    expect(createOrderRequest.safeParse({ ...order, order_amount: 0.5 }).success).toBe(false);
    expect(createOrderRequest.safeParse({ ...order, order_amount: 1.234 }).success).toBe(false);
    const bad = createOrderRequest.safeParse({ ...order, customer_details: { customer_id: 'cust_1', customer_phone: '12' } });
    expect(bad.success ? '' : firstIssue(bad.error)).toBe('customer_details.customer_phone : customer_phone must be 10 to 15 digits');
  });

  it('validates refunds and order pay requests', () => {
    expect(refundRequest.parse({ refund_id: 'rf_1', refund_amount: 5 }).refund_amount).toBe(500);
    expect(orderPayRequest.safeParse({ payment_session_id: 's', payment_method: { upi: { channel: 'collect', upi_id: 'a1@ybl' } } }).success).toBe(true);
    expect(orderPayRequest.safeParse({ payment_session_id: 's', payment_method: { upi: { channel: 'push' } } }).success).toBe(false);
  });
});
