// PhonePe's error envelope: { success: false, code, message, data }. Statuses follow the
// v2 API: 400 for validation, 401 for a bad or expired O-Bearer token, 404 for unknown ids.
import { EngineError } from '@sandpay/core';

export class PhonePeError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'PhonePeError';
    this.status = status;
    this.code = code;
  }
  toJSON() {
    return { success: false, code: this.code, message: this.message, data: {} };
  }
}

export const badRequest = (message: string) => new PhonePeError(400, 'BAD_REQUEST', message);
export const unauthorized = (message = 'Invalid or expired O-Bearer token') => new PhonePeError(401, 'AUTHORIZATION_FAILED', message);
export const orderNotFound = () => new PhonePeError(404, 'ORDER_NOT_FOUND', 'No order exists for this merchantOrderId');
export const refundNotFound = () => new PhonePeError(404, 'REFUND_NOT_FOUND', 'No refund exists for this merchantRefundId');
export const tooManyRequests = () => new PhonePeError(429, 'TOO_MANY_REQUESTS', 'Too many requests, try again later');
export const internalError = () => new PhonePeError(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong');
export const routeNotFound = () => new PhonePeError(404, 'NOT_FOUND', 'No such API');
export const gatewayTimeout = () => new PhonePeError(504, 'TIMED_OUT', 'The request timed out');

const ENGINE_CODES: Partial<Record<EngineError['reason'], [number, string]>> = {
  not_found: [404, 'NOT_FOUND'],
  payment_not_captured: [400, 'REFUND_NOT_ALLOWED'],
  payment_fully_refunded: [400, 'REFUND_NOT_ALLOWED'],
  refund_exceeds_payment: [400, 'REFUND_AMOUNT_EXCEEDED'],
  order_already_paid: [400, 'ORDER_ALREADY_COMPLETED'],
};

export function fromEngineError(error: EngineError): PhonePeError {
  const [status, code] = ENGINE_CODES[error.reason] ?? [400, 'BAD_REQUEST'];
  return new PhonePeError(status, code, error.message);
}

export function toPhonePeError(error: unknown): PhonePeError {
  if (error instanceof PhonePeError) return error;
  if (error instanceof EngineError) return fromEngineError(error);
  const code = (error as { code?: string; statusCode?: number }).code;
  if ((error as { statusCode?: number }).statusCode === 429) return tooManyRequests();
  if (code === 'FST_ERR_CTP_INVALID_JSON_BODY' || code === 'FST_ERR_CTP_EMPTY_JSON_BODY') return badRequest('The request body must be valid JSON');
  if (code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return badRequest('Unsupported content type');
  return internalError();
}
