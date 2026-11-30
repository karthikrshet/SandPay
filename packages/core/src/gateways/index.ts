// The gateways SandPay emulates. Core stays wire-format free: it only records which
// gateway an order belongs to, so webhooks, the dashboard and lookups can route by it.
import type { Order, Payment } from '../entities/index.ts';
import type { AnyEvent } from '../events/types.ts';

import type { Gateway } from '../entities/index.ts';

export const GATEWAYS = ['razorpay', 'phonepe', 'cashfree', 'payu', 'paytm', 'ccavenue', 'easebuzz', 'instamojo', 'juspay', 'pinelabs', 'zaakpay', 'billdesk', 'airpay', 'stripe', 'paypal'] as const satisfies readonly Gateway[];

/** Gateways whose customers usually pay in currencies other than INR. */
export const GLOBAL_GATEWAYS: readonly GatewayId[] = ['stripe', 'paypal'];
export type GatewayId = Gateway;

/** Orders created before multi-gateway support (and Razorpay orders) carry no gateway field. */
export const DEFAULT_GATEWAY: GatewayId = 'razorpay';

export const isGatewayId = (value: unknown): value is GatewayId =>
  typeof value === 'string' && (GATEWAYS as readonly string[]).includes(value);

export const gatewayOf = (entity: Pick<Order, 'gateway'> | Pick<Payment, 'gateway'> | null | undefined): GatewayId =>
  entity?.gateway ?? DEFAULT_GATEWAY;

/** Display names for the dashboard and CLI. */
export const GATEWAY_LABELS: Record<GatewayId, string> = {
  razorpay: 'Razorpay',
  phonepe: 'PhonePe',
  cashfree: 'Cashfree',
  payu: 'PayU',
  paytm: 'Paytm',
  ccavenue: 'CCAvenue',
  easebuzz: 'Easebuzz',
  instamojo: 'Instamojo',
  juspay: 'Juspay',
  pinelabs: 'Pine Labs Plural',
  zaakpay: 'Zaakpay',
  billdesk: 'BillDesk',
  airpay: 'Airpay',
  stripe: 'Stripe',
  paypal: 'PayPal',
};

/**
 * The gateway an event belongs to: taken from the order or payment it carries. Events
 * without either (clock, plans, settlements) belong to the default gateway.
 */
export function eventGateway(event: AnyEvent): GatewayId {
  const data = event.data as { order?: Order; payment?: Payment };
  if (data.order) return gatewayOf(data.order);
  if (data.payment) return gatewayOf(data.payment);
  return DEFAULT_GATEWAY;
}
