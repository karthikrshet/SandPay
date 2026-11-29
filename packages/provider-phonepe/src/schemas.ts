// Request bodies for the PhonePe PG v2 API. Unknown fields are allowed (PhonePe ignores
// them too); the fields SandPay reads are validated strictly.
import { z } from 'zod';

const merchantId = z.string().min(1).max(63).regex(/^[A-Za-z0-9_-]+$/, 'only letters, digits, _ and - are allowed');

const metaInfo = z.record(z.string().regex(/^udf\d{1,2}$/, 'metaInfo keys are udf1…udf15'), z.string().max(256)).optional();

export const tokenForm = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  client_version: z.coerce.string().min(1),
  grant_type: z.literal('client_credentials'),
});

export const payRequest = z.object({
  merchantOrderId: merchantId,
  amount: z.number().int().min(100, 'amount must be at least 100 paise'),
  expireAfter: z.number().int().min(300).max(3600).optional(),
  metaInfo,
  paymentFlow: z.object({
    type: z.literal('PG_CHECKOUT'),
    message: z.string().max(255).optional(),
    merchantUrls: z.object({ redirectUrl: z.url() }).optional(),
  }),
});
export type PayRequest = z.infer<typeof payRequest>;

export const refundRequest = z.object({
  merchantRefundId: merchantId,
  originalMerchantOrderId: merchantId,
  amount: z.number().int().min(100, 'amount must be at least 100 paise'),
});
export type RefundRequest = z.infer<typeof refundRequest>;

/** "merchantOrderId: only letters…" — the first issue, in PhonePe's one-line message style. */
export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'invalid request';
}
