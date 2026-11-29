// What the fake customer can do on a SandPay hosted payment page, shared by every
// non-Razorpay gateway, plus the magic values that force an outcome.
import type { PaymentError, PaymentMethod, PaymentOutcome } from '@sandpay/core';

export interface TestOutcome {
  id: string;
  label: string;
  /** One line under the button: what the merchant's app will see. */
  effect: string;
  outcome: PaymentOutcome;
}

const fail = (reason: string, description: string, source = 'customer', code = 'BAD_REQUEST_ERROR'): PaymentOutcome => ({
  kind: 'fail',
  error: { code, description, source, step: 'payment_authorization', reason } satisfies PaymentError,
});

export const TEST_OUTCOMES: readonly TestOutcome[] = [
  { id: 'success', label: 'Pay successfully', effect: 'The payment succeeds and your success webhook fires.', outcome: { kind: 'success' } },
  { id: 'pending', label: 'Leave pending', effect: 'The bank never answers: status stays PENDING until you resolve it.', outcome: { kind: 'pending' } },
  { id: 'insufficient_funds', label: 'Fail: insufficient funds', effect: 'The payment fails; the account has too little balance.', outcome: fail('insufficient_funds', 'The account does not have enough balance.') },
  { id: 'bank_down', label: 'Fail: bank down', effect: "The payment fails with a bank-side error.", outcome: fail('bank_technical_error', 'The bank is having technical issues.', 'bank', 'GATEWAY_ERROR') },
  { id: 'upi_pin', label: 'Fail: wrong UPI PIN', effect: 'The customer enters a wrong PIN; the payment fails.', outcome: fail('incorrect_pin', 'The UPI PIN entered was incorrect.') },
  { id: 'cancelled', label: 'Cancel payment', effect: 'The customer closes the app; the payment fails as cancelled.', outcome: fail('payment_cancelled', 'The customer cancelled the payment.') },
];

export function findOutcome(id: string): TestOutcome | undefined {
  return TEST_OUTCOMES.find((o) => o.id === id);
}

/** Magic test values. They win over the button pressed, so automated tests need no clicks. */
export const MAGIC_VPAS: Readonly<Record<string, string>> = {
  'success@sandpay': 'success',
  'failure@sandpay': 'insufficient_funds',
  'pending@sandpay': 'pending',
  'success@razorpay': 'success',
  'failure@razorpay': 'insufficient_funds',
};

export const MAGIC_CARDS: Readonly<Record<string, string>> = {
  '4111111111111111': 'success',
  '5267318187975449': 'success',
  '4000000000000002': 'insufficient_funds',
  '4000000000000119': 'bank_down',
};

export interface OutcomeInput {
  /** Button pressed on the page. */
  outcomeId: string;
  method: PaymentMethod;
  vpa?: string | null;
  cardNumber?: string | null;
}

/** Applies magic values over the pressed button. */
export function resolveOutcome(input: OutcomeInput): TestOutcome {
  const vpa = input.vpa?.trim().toLowerCase();
  const card = input.cardNumber?.replace(/\s|-/g, '');
  const magic = (input.method === 'upi' && vpa && MAGIC_VPAS[vpa]) || (input.method === 'card' && card && MAGIC_CARDS[card]) || null;
  return findOutcome(magic ?? input.outcomeId) ?? (TEST_OUTCOMES[0] as TestOutcome);
}
