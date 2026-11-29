// Applies per-order chaos presets at the server level: webhook drops, duplicates and
// delays (dispatcher hooks), and refunds that fail during processing (before tick()).
import { type AnyEvent, type Engine, type Order, type Payment, type Refund } from '@sandpay/core';
import { chaosOf, LATE_WEBHOOK_MS, resolveDuePayments, type ChaosPresetId } from '@sandpay/gateway-kit';
import type { EventFaults } from '@sandpay/webhooks';

/** The order an event is about, looked up fresh so a preset set after creation applies. */
export function orderOfEvent(engine: Engine, event: AnyEvent): Order | undefined {
  const data = event.data as { order?: Order; payment?: Payment; refund?: Refund };
  const orderId = data.order?.id ?? data.payment?.orderId ?? (data.refund ? engine.findPayment(data.refund.paymentId)?.orderId : undefined);
  return orderId ? engine.findOrder(orderId) : undefined;
}

export function chaosForEvent(engine: Engine, event: AnyEvent): ChaosPresetId | null {
  return chaosOf(orderOfEvent(engine, event));
}

export function eventFaults(engine: Engine, event: AnyEvent): EventFaults {
  switch (chaosForEvent(engine, event)) {
    case 'missing_webhook':
      return { drop: true };
    case 'duplicate_webhook':
      return { duplicate: true };
    case 'late_webhook':
      return { delayMs: LATE_WEBHOOK_MS };
    default:
      return {};
  }
}

/** refund_fails: pending refunds on such orders fail when they come due, instead of processing. */
export function failChaosRefunds(engine: Engine): Refund[] {
  const now = engine.now();
  const failed: Refund[] = [];
  for (const refund of engine.listRefunds()) {
    if (refund.status !== 'pending' || refund.processAt > now) continue;
    const payment = engine.findPayment(refund.paymentId);
    const order = payment?.orderId ? engine.findOrder(payment.orderId) : undefined;
    if (chaosOf(order) === 'refund_fails') failed.push(engine.failRefund(refund.id));
  }
  return failed;
}

/** Time-driven chaos and simulator work, run before the engine's own tick. */
export function chaosTick(engine: Engine): number {
  return failChaosRefunds(engine).length + resolveDuePayments(engine).length;
}
