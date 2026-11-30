import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { fieldsChecksum } from './checksum.ts';
import { orderDetail, responseFields, txnStatus } from './serializers.ts';

describe('Zaakpay serializers', () => {
  const engine = createEngine({ seed: 'zp-ser', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 50_000, receipt: 'ZP-1', gateway: 'zaakpay' });
  const payment = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });

  it('signs the return fields', () => {
    const { checksum, ...rest } = responseFields(order, payment, 'MID', 'secret');
    expect(rest).toMatchObject({ orderId: 'ZP-1', amount: '50000', responseCode: '100', paymentMode: 'CC' });
    expect(checksum).toBe(fieldsChecksum(rest, 'secret'));
  });

  it('tracks refunds in status and details', () => {
    expect(txnStatus(undefined)).toBe('INITIATED');
    const refund = engine.createRefund(payment.id, { amount: 1000, receipt: 'ZR-1' });
    const detail = orderDetail(order, engine.getPayment(payment.id), [engine.getRefund(refund.id)]);
    expect(detail).toMatchObject({ txnStatus: 'PARTIALLY_REFUNDED', responseCode: '100', refundDetails: [{ merchantRefId: 'ZR-1', amount: '1000', status: 'SUCCESS' }] });
  });
});
