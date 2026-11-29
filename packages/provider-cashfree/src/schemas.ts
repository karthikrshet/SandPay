// Request bodies for the Cashfree PG API. Amounts arrive in rupees (decimals) and are
// converted to integer paise at this edge.
import { rupeesToPaise } from '@sandpay/gateway-kit';
import { z } from 'zod';

const reference = z.string().min(1).max(50).regex(/^[A-Za-z0-9_-]+$/, 'only alphanumeric, _ and - are allowed');
const rupees = z.union([z.number(), z.string()]).transform((value, ctx) => {
  const paise = rupeesToPaise(value);
  if (paise === null || paise < 100) {
    ctx.addIssue({ code: 'custom', message: 'must be a rupee amount of at least 1.00 with up to 2 decimals' });
    return z.NEVER;
  }
  return paise;
});

export const createOrderRequest = z.object({
  order_id: reference.optional(),
  order_amount: rupees,
  order_currency: z.literal('INR'),
  customer_details: z.object({
    customer_id: z.string().min(3).max(50),
    customer_phone: z.string().regex(/^\+?\d{10,15}$/, 'customer_phone must be 10 to 15 digits'),
    customer_email: z.email().optional(),
    customer_name: z.string().max(100).optional(),
  }),
  order_meta: z
    .object({
      return_url: z.url().optional(),
      notify_url: z.url().optional(),
      payment_methods: z.string().max(200).optional(),
    })
    .optional(),
  order_note: z.string().max(200).optional(),
  order_tags: z.record(z.string(), z.string().max(255)).optional(),
  order_expiry_time: z.iso.datetime({ offset: true }).optional(),
});
export type CreateOrderRequest = z.infer<typeof createOrderRequest>;

export const terminateOrderRequest = z.object({ order_status: z.literal('TERMINATED') });

export const refundRequest = z.object({
  refund_id: reference,
  refund_amount: rupees,
  refund_note: z.string().max(100).optional(),
  refund_speed: z.enum(['STANDARD', 'INSTANT']).optional(),
});

/** POST /pg/orders/sessions — server-to-server pay (UPI collect/intent, ...). */
export const orderPayRequest = z.object({
  payment_session_id: z.string().min(1),
  payment_method: z.object({
    upi: z.object({ channel: z.enum(['collect', 'link', 'qrcode']), upi_id: z.string().optional() }).optional(),
    card: z.object({ channel: z.literal('link').optional(), card_number: z.string(), card_holder_name: z.string().optional(), card_expiry_mm: z.string(), card_expiry_yy: z.string(), card_cvv: z.string() }).optional(),
    netbanking: z.object({ channel: z.literal('link').optional(), netbanking_bank_code: z.number() }).optional(),
    app: z.object({ channel: z.literal('link').optional(), provider: z.string(), phone: z.string() }).optional(),
    pay_later: z.object({ channel: z.literal('link').optional(), provider: z.string(), phone: z.string() }).optional(),
    cardless_emi: z.object({ channel: z.literal('link').optional(), provider: z.string(), phone: z.string() }).optional(),
  }),
});
export type OrderPayRequest = z.infer<typeof orderPayRequest>;

export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join('.') || 'body'} : ${issue.message}` : 'invalid request';
}
