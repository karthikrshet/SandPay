import type { CardType, Notes, Paise, Payment, PaymentError, PaymentMethod, UpiFlow } from '../entities/index.ts';
import { assertTransition } from '../machines/index.ts';
import { computeFee } from '../money/index.ts';
import type { EngineContext } from './context.ts';
import { EngineError, notFound } from './errors.ts';
import { amountDue, assertAmount, type OrderOps } from './orders.ts';

/** What the (fake) customer and bank do with this attempt. */
export type PaymentOutcome =
  | { kind: 'success' }
  | { kind: 'authorize_only' }
  /** The bank has not answered yet; resolve it later with resolvePendingPayment. */
  | { kind: 'pending' }
  | { kind: 'fail'; error: PaymentError };

export interface PaymentAttemptInput {
  orderId: string;
  method: PaymentMethod;
  outcome: PaymentOutcome;
  /** Defaults to the order's amount due. */
  amount?: Paise;
  email?: string | null;
  contact?: string | null;
  description?: string | null;
  notes?: Notes;
  vpa?: string | null;
  bank?: string | null;
  wallet?: string | null;
  upiFlow?: UpiFlow;
  cardNetwork?: string;
  cardType?: CardType;
  /** Lender or app for cardless_emi, paylater and app. */
  provider?: string;
  emiMonths?: number;
}

const usesCard = (method: PaymentMethod): boolean => method === 'card' || method === 'emi';

export interface PaymentFilter {
  orderId?: string;
}

export function createPaymentOps(ctx: EngineContext, orders: OrderOps) {
  const findPayment = (id: string): Payment | undefined => ctx.state.payments.get(id);
  const getPayment = (id: string): Payment => {
    const payment = findPayment(id);
    if (!payment) throw notFound('payment', id);
    return payment;
  };

  const ops = {
    findPayment,
    getPayment,

    listPayments(filter: PaymentFilter = {}): Payment[] {
      const all = [...ctx.state.payments.values()].reverse();
      return filter.orderId ? all.filter((p) => p.orderId === filter.orderId) : all;
    },

    /**
     * Late authorization: the bank confirms a payment after it was reported failed (typically a
     * UPI timeout). The payment becomes authorized and, with auto-capture, is captured unless
     * the order was paid in the meantime.
     */
    lateAuthorize(id: string): Payment {
      const payment = getPayment(id);
      if (payment.status !== 'failed') throw new EngineError('payment_not_failed', `only failed payments can be authorized late; ${id} is ${payment.status}`);
      assertTransition('payment', payment.status, 'authorized');
      const authorized: Payment = { ...payment, status: 'authorized', error: null, authorizedAt: ctx.now() };
      ctx.emit('payment.authorized', { payment: authorized });
      const order = payment.orderId ? orders.getOrder(payment.orderId) : null;
      const autoCapture = order ? (order.autoCapture ?? ctx.config.autoCapture) : false;
      const fits = order !== null && order.amountPaid + authorized.amount <= order.amount;
      return autoCapture && fits ? ops.capturePayment(authorized.id, { amount: authorized.amount }) : authorized;
    },

    /** Payments still waiting for the bank (status created), newest first. */
    listPendingPayments(): Payment[] {
      return ops.listPayments().filter((p) => p.status === 'created');
    },

    /**
     * Settles a pending payment: the bank finally says yes (success / authorize_only) or no.
     * Success auto-captures like a normal attempt, unless the order was paid meanwhile.
     */
    resolvePendingPayment(id: string, outcome: Exclude<PaymentOutcome, { kind: 'pending' }>): Payment {
      const payment = getPayment(id);
      if (payment.status !== 'created') throw new EngineError('payment_not_pending', `only pending payments can be resolved; ${id} is ${payment.status}`);
      if (outcome.kind === 'fail') {
        assertTransition('payment', payment.status, 'failed');
        const failed: Payment = { ...payment, status: 'failed', error: outcome.error };
        ctx.emit('payment.failed', { payment: failed });
        return failed;
      }
      assertTransition('payment', payment.status, 'authorized');
      const authorized: Payment = { ...payment, status: 'authorized', authorizedAt: ctx.now() };
      ctx.emit('payment.authorized', { payment: authorized });
      const order = payment.orderId ? orders.getOrder(payment.orderId) : null;
      const autoCapture = outcome.kind === 'success' && (order?.autoCapture ?? ctx.config.autoCapture);
      const fits = order === null || order.amountPaid + authorized.amount <= order.amount;
      return autoCapture && fits ? ops.capturePayment(authorized.id, { amount: authorized.amount }) : authorized;
    },

    /** Releases an uncaptured authorization back to the customer (authorized → refunded). */
    releaseAuthorization(id: string): Payment {
      const payment = getPayment(id);
      if (payment.status !== 'authorized') throw new EngineError('payment_not_authorized', `only authorized payments can be released; ${id} is ${payment.status}`);
      assertTransition('payment', payment.status, 'refunded');
      const released: Payment = { ...payment, status: 'refunded', amountRefunded: payment.amount, refundStatus: 'full' };
      ctx.emit('payment.updated', { payment: released });
      return released;
    },

    updatePaymentNotes(id: string, notes: Notes): Payment {
      const payment: Payment = { ...getPayment(id), notes };
      ctx.emit('payment.updated', { payment });
      return payment;
    },

    /** Runs one checkout attempt against an order: authorize (and maybe capture) or fail. */
    attemptPayment(input: PaymentAttemptInput): Payment {
      const order = orders.getOrder(input.orderId);
      if (order.status === 'paid') throw new EngineError('order_already_paid', `order ${order.id} is already paid`, 'order_id');
      const due = amountDue(order);
      const amount = input.amount ?? due;
      assertAmount(amount);
      if (amount > due) throw new EngineError('amount_exceeds_amount_due', 'amount exceeds the amount due on the order', 'amount');
      if (!order.partialPayment && amount !== due) {
        throw new EngineError('partial_payment_not_allowed', 'partial payments are not enabled for this order', 'amount');
      }

      const attemptedOrder = { ...order, attempts: order.attempts + 1, status: order.status === 'created' ? ('attempted' as const) : order.status };
      assertTransition('order', order.status, attemptedOrder.status);
      ctx.emit('order.updated', { order: attemptedOrder });

      const created: Payment = {
        id: ctx.newId('pay'),
        orderId: order.id,
        amount,
        currency: order.currency,
        status: 'created',
        method: input.method,
        captured: false,
        description: input.description ?? null,
        email: input.email ?? null,
        contact: input.contact ?? null,
        bank: input.method === 'netbanking' || input.method === 'bank_transfer' ? (input.bank ?? null) : null,
        wallet: input.method === 'wallet' ? (input.wallet ?? null) : null,
        vpa: input.method === 'upi' ? (input.vpa ?? null) : null,
        cardId: usesCard(input.method) ? ctx.newId('card') : null,
        ...(input.method === 'upi' && input.upiFlow && { upiFlow: input.upiFlow }),
        ...(usesCard(input.method) && input.cardNetwork && { cardNetwork: input.cardNetwork }),
        ...(usesCard(input.method) && input.cardType && { cardType: input.cardType }),
        ...((input.method === 'cardless_emi' || input.method === 'paylater' || input.method === 'app') && input.provider && { provider: input.provider }),
        ...((input.method === 'emi' || input.method === 'cardless_emi') && input.emiMonths && { emiMonths: input.emiMonths }),
        amountRefunded: 0,
        refundStatus: null,
        fee: null,
        tax: null,
        error: null,
        notes: input.notes ?? {},
        ...(order.gateway && { gateway: order.gateway }),
        createdAt: ctx.now(),
        authorizedAt: null,
        capturedAt: null,
      };

      if (input.outcome.kind === 'pending') {
        ctx.emit('payment.created', { payment: created });
        return created;
      }

      if (input.outcome.kind === 'fail') {
        assertTransition('payment', created.status, 'failed');
        const failed: Payment = { ...created, status: 'failed', error: input.outcome.error };
        ctx.emit('payment.failed', { payment: failed });
        return failed;
      }

      assertTransition('payment', created.status, 'authorized');
      const authorized: Payment = { ...created, status: 'authorized', authorizedAt: ctx.now() };
      ctx.emit('payment.authorized', { payment: authorized });

      const autoCapture = input.outcome.kind === 'success' && (order.autoCapture ?? ctx.config.autoCapture);
      return autoCapture ? ops.capturePayment(authorized.id, { amount: authorized.amount }) : authorized;
    },

    /** Claims an authorized payment. The amount must equal the authorized amount. */
    capturePayment(id: string, input: { amount: Paise; currency?: string }): Payment {
      const payment = getPayment(id);
      if (payment.captured) throw new EngineError('payment_already_captured', `payment ${id} has already been captured`);
      if (payment.status !== 'authorized') {
        throw new EngineError('payment_not_authorized', `only authorized payments can be captured; ${id} is ${payment.status}`);
      }
      if (input.amount !== payment.amount) {
        throw new EngineError('capture_amount_mismatch', 'capture amount must equal the authorized amount', 'amount');
      }
      if (input.currency !== undefined && input.currency !== payment.currency) {
        throw new EngineError('currency_mismatch', 'currency does not match the payment currency', 'currency');
      }

      // Two payments can be authorized against one order; only one may settle it.
      const order = payment.orderId ? orders.getOrder(payment.orderId) : null;
      if (order && order.amountPaid + payment.amount > order.amount) {
        throw order.status === 'paid'
          ? new EngineError('order_already_paid', `order ${order.id} is already paid`)
          : new EngineError('amount_exceeds_amount_due', 'capturing this payment would exceed the amount due on the order', 'amount');
      }

      const { fee, tax } = computeFee(payment.amount, ctx.config.fees);
      assertTransition('payment', payment.status, 'captured');
      const captured: Payment = { ...payment, status: 'captured', captured: true, fee, tax, capturedAt: ctx.now() };
      ctx.emit('payment.captured', { payment: captured });

      if (order) {
        const amountPaid = order.amountPaid + captured.amount;
        const status = amountPaid >= order.amount ? 'paid' : order.status;
        assertTransition('order', order.status, status);
        const updated = { ...order, amountPaid, status };
        if (status === 'paid') ctx.emit('order.paid', { order: updated, payment: captured });
        else ctx.emit('order.updated', { order: updated });
      }
      return captured;
    },
  };
  return ops;
}

export type PaymentOps = ReturnType<typeof createPaymentOps>;
