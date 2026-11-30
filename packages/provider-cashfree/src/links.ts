// Cashfree Payment Links under /pg/links (API version 2023-08-01):
//   POST /pg/links                      → ACTIVE link with link_url
//   GET  /pg/links/:link_id
//   POST /pg/links/:link_id/cancel
//   GET  /pg/links/:link_id/orders
import { randomBytes } from 'node:crypto';
import type { Engine, Order } from '@sandpay/core';
import { cancelLink, createLink, findLink, isSafeRedirectUrl, linkState, numericId, rupeesToPaise } from '@sandpay/gateway-kit';
import type { FastifyInstance } from 'fastify';
import { conflict, invalid, notFound } from './errors.ts';
import { istTime, paymentStatus } from './format.ts';

export const LINK_PATH = '/_sandpay/link/cashfree';
const STATUS = { active: 'ACTIVE', partially_paid: 'PARTIALLY_PAID', paid: 'PAID', expired: 'EXPIRED', cancelled: 'CANCELLED' } as const;

export const findByLinkToken = (engine: Engine, token: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'cashfree' && o.meta?.kind === 'link' && o.meta.linkToken === token);

export function serializeLink(engine: Engine, link: Order, publicUrl: string) {
  return {
    cf_link_id: numericId(`link_${link.id}`),
    link_id: link.receipt,
    link_status: STATUS[linkState(engine, link)],
    link_currency: link.currency,
    link_amount: link.amount / 100,
    link_amount_paid: link.amountPaid / 100,
    link_partial_payments: link.partialPayment,
    link_minimum_partial_amount: link.meta?.minPartial ? Number(link.meta.minPartial) / 100 : null,
    link_purpose: link.meta?.purpose ?? '',
    link_created_at: istTime(link.createdAt),
    link_expiry_time: istTime(Number(link.meta?.expireAt ?? 0)),
    customer_details: JSON.parse(link.meta?.customer ?? '{}') as unknown,
    link_meta: { return_url: link.meta?.returnUrl ?? null, notify_url: link.meta?.notifyUrl ?? null },
    link_url: `${publicUrl}${LINK_PATH}/${link.meta?.linkToken ?? ''}`,
    link_notes: JSON.parse(link.meta?.notes ?? '{}') as unknown,
    link_auto_reminders: link.meta?.reminders === '1',
    link_notify: { send_sms: false, send_email: false },
  };
}

type Body = Record<string, unknown>;
const record = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);
const money = (v: unknown): number | null => (typeof v === 'number' ? rupeesToPaise(v.toFixed(2)) : typeof v === 'string' ? rupeesToPaise(v) : null);

export function cashfreeLinkRoutes(app: FastifyInstance, options: { engine: Engine; publicUrl: () => string }): void {
  const { engine } = options;
  const linkOr404 = (id: string) => {
    const link = findLink(engine, 'cashfree', id);
    if (!link) throw notFound('link');
    return link;
  };

  app.post('/links', (request) => {
    const b = record(request.body);
    const id = text(b.link_id);
    if (!id || !/^[\w-]{1,50}$/.test(id)) throw invalid('link_id is missing in the request');
    if (engine.findOrderByReference('cashfree', id)) throw conflict('link with same link_id already exists');
    const amount = money(b.link_amount);
    if (amount === null || amount < 100) throw invalid('link_amount must be at least 1');
    if (!text(b.link_purpose)) throw invalid('link_purpose is missing in the request');
    const customer = record(b.customer_details);
    if (!text(customer.customer_phone)) throw invalid('customer_details.customer_phone is missing in the request');
    const meta = record(b.link_meta);
    for (const url of [text(meta.return_url), text(meta.notify_url)]) if (url && !isSafeRedirectUrl(url)) throw invalid('link_meta urls must be http(s)');
    const expiry = text(b.link_expiry_time) ? Math.floor(Date.parse(text(b.link_expiry_time) ?? '') / 1000) : undefined;
    if (expiry !== undefined && !(expiry > engine.now())) throw invalid('link_expiry_time must be a future ISO time');
    const minPartial = money(b.link_minimum_partial_amount);
    const link = createLink(engine, 'cashfree', {
      reference: id,
      amount,
      partial: b.link_partial_payments === true,
      ...(minPartial !== null && { minPartial }),
      ...(expiry !== undefined && { expireAt: expiry }),
      meta: {
        linkToken: randomBytes(9).toString('base64url'),
        purpose: text(b.link_purpose) ?? '',
        customer: JSON.stringify(customer),
        ...(text(meta.return_url) && { returnUrl: text(meta.return_url) }),
        ...(text(meta.notify_url) && { notifyUrl: text(meta.notify_url) }),
        ...(b.link_notes !== undefined && { notes: JSON.stringify(record(b.link_notes)) }),
        ...(b.link_auto_reminders === true && { reminders: '1' }),
      },
    });
    return serializeLink(engine, link, options.publicUrl());
  });

  app.get<{ Params: { id: string } }>('/links/:id', (request) => serializeLink(engine, linkOr404(request.params.id), options.publicUrl()));

  app.post<{ Params: { id: string } }>('/links/:id/cancel', (request) => {
    const link = linkOr404(request.params.id);
    if (linkState(engine, link) !== 'active') throw invalid('only ACTIVE links without payments can be cancelled');
    return serializeLink(engine, cancelLink(engine, link), options.publicUrl());
  });

  app.get<{ Params: { id: string } }>('/links/:id/orders', (request) => {
    const link = linkOr404(request.params.id);
    return engine.listPayments({ orderId: link.id }).map((p) => ({ cf_order_id: numericId(p.id), order_id: `${link.receipt ?? ''}_${p.id.slice(-6)}`, entity: 'order', order_currency: link.currency, order_amount: p.amount / 100, order_status: p.captured ? 'PAID' : 'ACTIVE', payment_status: paymentStatus(p), created_at: istTime(p.createdAt) }));
  });
}
