// Cashfree's error envelope: { message, code, type }, with type one of
// invalid_request_error, authentication_error, rate_limit_error, api_error.
import { EngineError } from '@sandpay/core';

export class CashfreeError extends Error {
  readonly status: number;
  readonly code: string;
  readonly type: string;
  constructor(status: number, code: string, type: string, message: string) {
    super(message);
    this.name = 'CashfreeError';
    this.status = status;
    this.code = code;
    this.type = type;
  }
  toJSON() {
    return { message: this.message, code: this.code, type: this.type };
  }
}

export const invalid = (message: string, code = 'request_failed') => new CashfreeError(400, code, 'invalid_request_error', message);
export const authFailed = () => new CashfreeError(401, 'request_failed', 'authentication_error', 'authentication Failed');
export const notFound = (what: string) => new CashfreeError(404, `${what}_not_found`, 'invalid_request_error', `${what} does not exist`);
export const conflict = (message: string) => new CashfreeError(409, 'request_failed', 'invalid_request_error', message);
export const rateLimited = () => new CashfreeError(429, 'request_failed', 'rate_limit_error', 'Too many requests');
export const apiError = () => new CashfreeError(500, 'internal_error', 'api_error', 'internal Server Error');
export const timeout = () => new CashfreeError(504, 'request_timeout', 'api_error', 'the request timed out');

const ENGINE: Partial<Record<EngineError['reason'], [number, string, string]>> = {
  not_found: [404, 'not_found', 'resource not found'],
  payment_not_captured: [400, 'refund_not_allowed', 'refund is allowed only on successful payments'],
  payment_fully_refunded: [400, 'refund_not_allowed', 'payment is already fully refunded'],
  refund_exceeds_payment: [400, 'refund_amount_invalid', 'refund_amount exceeds the refundable amount'],
  order_already_paid: [409, 'order_already_paid', 'order is already paid'],
};

export function toCashfreeError(error: unknown): CashfreeError {
  if (error instanceof CashfreeError) return error;
  if (error instanceof EngineError) {
    const [status, code, message] = ENGINE[error.reason] ?? [400, 'request_failed', error.message];
    return new CashfreeError(status, code, 'invalid_request_error', message);
  }
  const fastify = error as { code?: string; statusCode?: number };
  if (fastify.statusCode === 429) return rateLimited();
  if (fastify.code?.startsWith('FST_ERR_CTP')) return invalid('request body is not valid JSON');
  return apiError();
}
