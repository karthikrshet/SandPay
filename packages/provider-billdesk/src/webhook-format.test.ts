import { createEngine, type AnyEvent } from '@sandpay/core';
import { DEMO_CREDENTIALS } from '@sandpay/gateway-kit';
import { describe, expect, it } from 'vitest';
import { decodeJws, verifyJws } from './jws.ts';
import { billdeskWebhookFormat } from './webhook-format.ts';

describe('BillDesk webhooks', () => {
  it('sends JWS transaction and refund notifications', () => {
    const engine = createEngine({ seed: 'bd-wh', config: { refundDelaySeconds: { normal: 0, optimum: 0 } } });
    const demo = DEMO_CREDENTIALS.billdesk;
    const format = billdeskWebhookFormat(engine, () => demo);
    const sent: { name: string; rawBody?: string }[] = [];
    engine.subscribe((event: AnyEvent) => {
      const m = format.format(event);
      if (m) sent.push(m);
    });
    const order = engine.createOrder({ amount: 1000, receipt: 'BD-W', gateway: 'billdesk', meta: { mercid: demo.id } });
    const paid = engine.attemptPayment({ orderId: order.id, method: 'card', outcome: { kind: 'success' } });
    engine.createRefund(paid.id, { receipt: 'BRW' });
    expect(sent.map((s) => s.name)).toEqual(['TRANSACTION', 'REFUND']);
    expect(verifyJws(sent[0]?.rawBody ?? '', demo.secret)).toBe(true);
    expect(decodeJws(sent[1]?.rawBody ?? '')?.payload).toMatchObject({ objectid: 'refund', merc_refund_ref_no: 'BRW' });
    expect(format.headers('', '', 'evt')).toMatchObject({ 'content-type': 'application/jose', 'bd-traceid': 'evt' });
  });
});
