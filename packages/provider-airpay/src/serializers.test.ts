import { createEngine } from '@sandpay/core';
import { describe, expect, it } from 'vitest';
import { secureHash } from './checksum.ts';
import { responseFields, verifyXml } from './serializers.ts';

const C = { mercid: 'M1', username: 'u', password: 'p', secret: 's' };

describe('Airpay serializers', () => {
  const engine = createEngine({ seed: 'ap-ser', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
  const order = engine.createOrder({ amount: 12_345, receipt: 'AP-1', gateway: 'airpay' });

  it('signs return fields with ap_SecureHash', () => {
    const payment = engine.attemptPayment({ orderId: order.id, method: 'upi', vpa: 'asha@okicici', outcome: { kind: 'success' } });
    const fields = responseFields(order, payment, C);
    expect(fields).toMatchObject({ TRANSACTIONID: 'AP-1', AMOUNT: '123.45', TRANSACTIONSTATUS: '200', CHMOD: 'upi' });
    expect(fields.ap_SecureHash).toBe(secureHash({ TRANSACTIONID: 'AP-1', APTRANSACTIONID: fields.APTRANSACTIONID ?? '', AMOUNT: '123.45', TRANSACTIONSTATUS: '200', MESSAGE: 'Success' }, C));
    engine.createRefund(payment.id, { amount: 345, receipt: 'APR' });
    const xml = verifyXml(order, engine.getPayment(payment.id), engine.listRefunds({ paymentId: payment.id }), C);
    expect(xml).toContain('<TRANSACTIONSTATUS>200</TRANSACTIONSTATUS>');
    expect(xml).toContain('<MERCHANTREFUNDID>APR</MERCHANTREFUNDID><AMOUNT>3.45</AMOUNT><STATUS>Refunded</STATUS>');
  });

  it('reports unknown orders', () => {
    expect(verifyXml(undefined, undefined, [], C)).toContain('<TRANSACTIONSTATUS>404</TRANSACTIONSTATUS>');
  });
});
