// Domain entities. These are SandPay's own shapes (camelCase, internal fields allowed);
// provider packages map them to a gateway's wire format.

/** Free-form key-value pairs attached by the merchant. */
export type Notes = Record<string, string | number>;

/** Integer amount in the currency's smallest unit (paise for INR). */
export type Paise = number;

/** Unix time in seconds, the unit every entity timestamp uses. */
export type UnixSeconds = number;

export type OrderStatus = 'created' | 'attempted' | 'paid';

/** Which emulated gateway owns an entity. Absent means Razorpay (see core/gateways). */
export type Gateway =
  | 'razorpay'
  | 'phonepe'
  | 'cashfree'
  | 'payu'
  | 'paytm'
  | 'ccavenue'
  | 'easebuzz'
  | 'instamojo'
  | 'juspay'
  | 'pinelabs'
  | 'zaakpay'
  | 'billdesk'
  | 'airpay'
  | 'stripe'
  | 'paypal';

export interface Order {
  id: string;
  amount: Paise;
  amountPaid: Paise;
  currency: string;
  receipt: string | null;
  notes: Notes;
  status: OrderStatus;
  attempts: number;
  partialPayment: boolean;
  /** Overrides the engine's auto-capture default for this order's payments. */
  autoCapture: boolean | null;
  /** The gateway the order was created through; absent for Razorpay. */
  gateway?: Gateway;
  /**
   * Gateway-specific request fields a provider needs back later (redirect and callback URLs,
   * PayU udf fields, chaos preset). Never serialized to Razorpay clients.
   */
  meta?: Record<string, string>;
  createdAt: UnixSeconds;
}

export type PaymentStatus = 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
/**
 * Every method Indian gateways offer: UPI (intent, collect, QR), cards, netbanking,
 * wallets, card EMI, cardless EMI, pay later (BNPL), bank transfer (NEFT/RTGS/IMPS) and
 * app payments (CRED and similar).
 */
export type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'wallet' | 'emi' | 'cardless_emi' | 'paylater' | 'bank_transfer' | 'app';

export type UpiFlow = 'intent' | 'collect' | 'qr';
export type CardType = 'credit' | 'debit' | 'prepaid';
export type RefundState = 'partial' | 'full';

export interface PaymentError {
  code: string;
  description: string;
  source: string;
  step: string;
  reason: string;
}

export interface Payment {
  id: string;
  orderId: string | null;
  amount: Paise;
  currency: string;
  status: PaymentStatus;
  method: PaymentMethod;
  captured: boolean;
  description: string | null;
  email: string | null;
  contact: string | null;
  /** Method details: bank code, wallet name, UPI VPA or card id. */
  bank: string | null;
  wallet: string | null;
  vpa: string | null;
  cardId: string | null;
  /** UPI sub-flow; absent for non-UPI payments. */
  upiFlow?: UpiFlow;
  /** Card network and type for card and EMI payments. */
  cardNetwork?: string;
  cardType?: CardType;
  /** Lender or app for cardless_emi, paylater and app payments (e.g. zestmoney, lazypay, cred). */
  provider?: string;
  /** Tenure in months for emi and cardless_emi. */
  emiMonths?: number;
  amountRefunded: Paise;
  refundStatus: RefundState | null;
  /** Gateway fee including tax; set on capture. */
  fee: Paise | null;
  tax: Paise | null;
  error: PaymentError | null;
  notes: Notes;
  /** Copied from the order; absent for Razorpay. */
  gateway?: Gateway;
  createdAt: UnixSeconds;
  authorizedAt: UnixSeconds | null;
  capturedAt: UnixSeconds | null;
}

export type RefundStatus = 'pending' | 'processed' | 'failed';
export type RefundSpeed = 'normal' | 'optimum';
export type RefundSpeedProcessed = 'normal' | 'instant';

export interface Refund {
  id: string;
  paymentId: string;
  amount: Paise;
  currency: string;
  status: RefundStatus;
  speedRequested: RefundSpeed;
  speedProcessed: RefundSpeedProcessed | null;
  notes: Notes;
  receipt: string | null;
  createdAt: UnixSeconds;
  /** Internal: when the engine will move a pending refund to processed. */
  processAt: UnixSeconds;
  processedAt: UnixSeconds | null;
}

export interface Customer {
  id: string;
  name: string | null;
  email: string | null;
  contact: string | null;
  gstin: string | null;
  notes: Notes;
  createdAt: UnixSeconds;
}

export type PaymentLinkStatus = 'created' | 'partially_paid' | 'paid' | 'expired' | 'cancelled';

export interface PaymentLink {
  id: string;
  amount: Paise;
  amountPaid: Paise;
  currency: string;
  description: string | null;
  referenceId: string | null;
  status: PaymentLinkStatus;
  acceptPartial: boolean;
  firstMinPartialAmount: Paise | null;
  customer: { name: string | null; email: string | null; contact: string | null };
  notify: { sms: boolean; email: boolean };
  reminderEnable: boolean;
  notes: Notes;
  callbackUrl: string | null;
  callbackMethod: 'get' | null;
  expireBy: UnixSeconds | null;
  expiredAt: UnixSeconds | null;
  cancelledAt: UnixSeconds | null;
  /** Internal order that payments on this link are made against. */
  orderId: string;
  paymentIds: string[];
  /** Key id that created the link; its secret signs the callback. */
  keyId: string | null;
  createdAt: UnixSeconds;
  updatedAt: UnixSeconds;
}

export type PlanPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Plan {
  id: string;
  period: PlanPeriod;
  interval: number;
  item: { name: string; amount: Paise; currency: string; description: string | null };
  notes: Notes;
  createdAt: UnixSeconds;
}

export type SubscriptionStatus = 'created' | 'authenticated' | 'active' | 'pending' | 'halted' | 'cancelled' | 'completed';

export interface Subscription {
  id: string;
  planId: string;
  customerId: string | null;
  status: SubscriptionStatus;
  quantity: number;
  totalCount: number;
  paidCount: number;
  /** First charge time; null means charge on authentication. */
  startAt: UnixSeconds | null;
  /** When the next charge is due; null when nothing is scheduled. */
  chargeAt: UnixSeconds | null;
  currentStart: UnixSeconds | null;
  currentEnd: UnixSeconds | null;
  endedAt: UnixSeconds | null;
  /** Failed charges since the last success. */
  authAttempts: number;
  cancelAtCycleEnd: boolean;
  customerNotify: boolean;
  notes: Notes;
  paymentIds: string[];
  createdAt: UnixSeconds;
}

export type DisputeStatus = 'open' | 'under_review' | 'won' | 'lost';

export interface DisputeEvidence {
  summary?: string;
  shippingProof?: string[];
  billingProof?: string[];
  others?: string[];
}

export interface Dispute {
  id: string;
  paymentId: string;
  amount: Paise;
  currency: string;
  amountDeducted: Paise;
  reasonCode: string;
  reasonDescription: string;
  respondBy: UnixSeconds;
  status: DisputeStatus;
  phase: 'chargeback';
  evidence: DisputeEvidence | null;
  createdAt: UnixSeconds;
  resolvedAt: UnixSeconds | null;
}

export interface Settlement {
  id: string;
  /** Net amount paid out: payments minus fees, refunds and lost disputes. */
  amount: Paise;
  fees: Paise;
  tax: Paise;
  /** Bank reference for the payout. */
  utr: string;
  status: 'processed';
  paymentIds: string[];
  refundIds: string[];
  disputeIds: string[];
  createdAt: UnixSeconds;
}
