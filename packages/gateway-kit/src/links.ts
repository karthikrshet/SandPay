// Payment links for the non-Razorpay gateways, on top of the engine. A link is an order with
// meta.kind = 'link' (Razorpay keeps its own engine payment links). The hosted page charges
// the amount still due; partial links accept several payments until the total is paid.
import type { Engine, GatewayId, Order } from '@sandpay/core';

export type LinkState = 'active' | 'partially_paid' | 'paid' | 'expired' | 'cancelled';

export interface LinkSpec {
  reference: string;
  amount: number;
  currency?: string;
  partial?: boolean;
  /** Minimum first partial payment, paise. */
  minPartial?: number;
  /** Unix seconds; defaults to 30 days. */
  expireAt?: number;
  meta?: Record<string, string>;
}

export const isLink = (order: Order | undefined, gateway: GatewayId): order is Order => order?.gateway === gateway && order.meta?.kind === 'link';

export function createLink(engine: Engine, gateway: GatewayId, spec: LinkSpec): Order {
  return engine.createOrder({
    amount: spec.amount,
    currency: spec.currency ?? 'INR',
    receipt: spec.reference,
    gateway,
    partialPayment: spec.partial ?? false,
    autoCapture: true,
    meta: { ...spec.meta, kind: 'link', expireAt: String(spec.expireAt ?? engine.now() + 30 * 86_400), ...(spec.minPartial && { minPartial: String(spec.minPartial) }) },
  });
}

export function findLink(engine: Engine, gateway: GatewayId, reference: string): Order | undefined {
  const order = engine.findOrderByReference(gateway, reference);
  return isLink(order, gateway) ? order : undefined;
}

export function linkState(engine: Engine, link: Order): LinkState {
  if (link.status === 'paid') return 'paid';
  if (link.meta?.cancelledAt) return 'cancelled';
  if (engine.now() > Number(link.meta?.expireAt ?? Infinity)) return 'expired';
  return link.amountPaid > 0 ? 'partially_paid' : 'active';
}

export const cancelLink = (engine: Engine, link: Order): Order => engine.updateOrderMeta(link.id, { cancelledAt: String(engine.now()) });

export const isPayableLink = (engine: Engine, link: Order): boolean => {
  const state = linkState(engine, link);
  return state === 'active' || state === 'partially_paid';
};
