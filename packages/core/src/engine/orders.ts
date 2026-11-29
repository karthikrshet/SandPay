import type { Gateway, Notes, Order, Paise } from '../entities/index.ts';
import { isPaise } from '../money/index.ts';
import type { EngineContext } from './context.ts';
import { EngineError, notFound } from './errors.ts';

export interface CreateOrderInput {
  amount: Paise;
  currency?: string;
  receipt?: string | null;
  notes?: Notes;
  partialPayment?: boolean;
  autoCapture?: boolean | null;
  /** The emulated gateway creating the order; Razorpay when omitted. */
  gateway?: Gateway;
  /** Provider-only fields (see Order.meta). */
  meta?: Record<string, string>;
}

export const amountDue = (order: Order): Paise => order.amount - order.amountPaid;

export function assertAmount(amount: unknown, field = 'amount'): asserts amount is Paise {
  if (!isPaise(amount) || amount === 0) throw new EngineError('invalid_amount', `${field} must be a positive integer in paise`, field);
}

export function createOrderOps(ctx: EngineContext) {
  const findOrder = (id: string): Order | undefined => ctx.state.orders.get(id);
  const getOrder = (id: string): Order => {
    const order = findOrder(id);
    if (!order) throw notFound('order', id);
    return order;
  };

  return {
    findOrder,
    getOrder,

    createOrder(input: CreateOrderInput): Order {
      assertAmount(input.amount);
      const currency = input.currency ?? 'INR';
      if (!/^[A-Z]{3}$/.test(currency)) throw new EngineError('invalid_currency', 'currency must be a 3-letter ISO code', 'currency');
      const order: Order = {
        id: ctx.newId('order'),
        amount: input.amount,
        amountPaid: 0,
        currency,
        receipt: input.receipt ?? null,
        notes: input.notes ?? {},
        status: 'created',
        attempts: 0,
        partialPayment: input.partialPayment ?? false,
        autoCapture: input.autoCapture ?? null,
        ...(input.gateway && input.gateway !== 'razorpay' && { gateway: input.gateway }),
        ...(input.meta && Object.keys(input.meta).length > 0 && { meta: { ...input.meta } }),
        createdAt: ctx.now(),
      };
      ctx.emit('order.created', { order });
      return order;
    },

    /**
     * Finds an order by the merchant's own reference (Razorpay's receipt; PhonePe's
     * merchantOrderId, Cashfree's order_id, PayU's txnid, Paytm's ORDER_ID), within one gateway.
     */
    findOrderByReference(gateway: Gateway, reference: string): Order | undefined {
      for (const order of ctx.state.orders.values()) {
        if (order.receipt === reference && (order.gateway ?? 'razorpay') === gateway) return order;
      }
      return undefined;
    },

    /** Newest first, like the gateway's list endpoints. */
    listOrders(): Order[] {
      return [...ctx.state.orders.values()].reverse();
    },

    /** Merges provider-only fields into an order; an empty string removes a key. */
    updateOrderMeta(id: string, patch: Record<string, string>): Order {
      const current = getOrder(id);
      const meta: Record<string, string> = { ...current.meta };
      for (const [key, value] of Object.entries(patch)) {
        if (value === '') delete meta[key];
        else meta[key] = value;
      }
      const order: Order = { ...current, meta };
      if (Object.keys(meta).length === 0) delete order.meta;
      ctx.emit('order.updated', { order });
      return order;
    },

    updateOrderNotes(id: string, notes: Notes): Order {
      const order: Order = { ...getOrder(id), notes };
      ctx.emit('order.updated', { order });
      return order;
    },
  };
}

export type OrderOps = ReturnType<typeof createOrderOps>;
