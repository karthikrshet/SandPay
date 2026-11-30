// Paytm Subscriptions and Payment Links (approximate, modelled on Paytm's docs). Requests are
// signed like the other Paytm APIs (head.signature over JSON.stringify(body)).
//   POST /subscription/create?mid=&orderId=   → txnToken for showPaymentPage + subscriptionId
//   POST /subscription/checkStatus            → { mid, subsId }
//   POST /subscription/renew                  → { mid, orderId, subscriptionId, txnAmount } debit;
//                                               result via /v3/order/status
//   POST /subscription/cancel                 → { mid, subsId }
//   POST /link/create · /link/fetch · /link/fetchTransaction · /link/expire
import { randomBytes } from 'node:crypto';
import type { Engine, Order } from '@sandpay/core';
import { cancelLink, createLink, createMandate, executeDebit, isSafeRedirectUrl, linkState, mandateAuthorization, mandateState, numericId, revokeMandate, rupeesToPaise, type GatewayCredential, type MandateFrequency, type OutcomeOdds } from '@sandpay/gateway-kit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { PAY_PATH } from './routes.ts';
import { txnId } from './serializers.ts';

type ResultInfo = { resultStatus: string; resultCode: string; resultMsg: string };
interface Signed<B> {
  head?: { signature?: string };
  body?: B;
}
type Verified<B> = { ok: true; body: B; credential: GatewayCredential } | { ok: false; error: { resultInfo: ResultInfo } };

export interface RecurringContext {
  engine: Engine;
  publicUrl: () => string;
  random: { next(): number };
  odds?: () => OutcomeOdds | null;
  verified: <B extends { mid?: string }>(request: Signed<B>) => Verified<B>;
  respond: (reply: FastifyReply, mid: string | undefined, body: object, status?: number) => FastifyReply;
  fail: (code: string, msg: string, status?: string) => { resultInfo: ResultInfo };
}

const OK: ResultInfo = { resultStatus: 'S', resultCode: '0000', resultMsg: 'Success' };
const UNITS: Record<string, MandateFrequency> = { DAY: 'DAILY', WEEK: 'WEEKLY', MONTH: 'MONTHLY', YEAR: 'YEARLY', ONDEMAND: 'ASPRESENTED' };
const STATES = { pending: 'INIT', active: 'ACTIVE', failed: 'REJECTED', paused: 'SUSPENDED', revoked: 'CLOSED', expired: 'EXPIRED' } as const;
const LINK_STATES = { active: 'ACTIVE', partially_paid: 'ACTIVE', paid: 'PAID', expired: 'EXPIRED', cancelled: 'EXPIRED' } as const;

const ddmmyyyy = (seconds: number) => new Date((seconds + 19_800) * 1000).toISOString().slice(0, 10).split('-').reverse().join('/');
const parseDate = (text: string | undefined): number | undefined => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text ?? '') ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!m) return undefined;
  const [, a, b, c] = m;
  const iso = (text ?? '').includes('/') ? `${c ?? ''}-${b ?? ''}-${a ?? ''}` : `${a ?? ''}-${b ?? ''}-${c ?? ''}`;
  const t = Date.parse(`${iso}T23:59:59+05:30`);
  return Number.isNaN(t) ? undefined : Math.floor(t / 1000);
};

export const findSubscription = (engine: Engine, subsId: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'paytm' && o.meta?.kind === 'mandate' && o.meta.subscriptionId === subsId);
export const findPaytmLink = (engine: Engine, linkId: string): Order | undefined => engine.listOrders().find((o) => o.gateway === 'paytm' && o.meta?.kind === 'link' && o.meta.linkId === linkId);

export function subscriptionBody(engine: Engine, mandate: Order) {
  const auth = mandateAuthorization(engine, mandate);
  return {
    resultInfo: OK,
    subsId: mandate.meta?.subscriptionId,
    status: STATES[mandateState(engine, mandate)],
    orderId: mandate.receipt,
    subscriptionAmountType: mandate.meta?.amountType === 'FIXED' ? 'FIX' : 'VARIABLE',
    maxAmount: (Number(mandate.meta?.maxAmount ?? 0) / 100).toFixed(2),
    frequencyUnit: mandate.meta?.frequencyUnit ?? 'ONDEMAND',
    expiryDate: ddmmyyyy(Number(mandate.meta?.endAt ?? 0)),
    paymentMode: auth ? (auth.method === 'upi' ? 'UPI' : auth.method === 'card' ? 'CC' : 'BANK_MANDATE') : null,
    ...(auth?.captured && { authTxnId: txnId(auth) }),
  };
}

export function linkBody(engine: Engine, link: Order, publicUrl: string) {
  const url = `${publicUrl}${PAY_PATH}/${link.meta?.txnToken ?? ''}`;
  return {
    resultInfo: { resultStatus: 'SUCCESS', resultCode: '200', resultMessage: 'Success' },
    linkId: Number(link.meta?.linkId ?? 0),
    linkType: link.meta?.linkType ?? 'FIXED',
    linkName: link.meta?.linkName ?? '',
    linkDescription: link.meta?.linkDescription ?? '',
    longUrl: url,
    shortUrl: url,
    amount: link.amount / 100,
    expiryDate: ddmmyyyy(Number(link.meta?.expireAt ?? 0)),
    isActive: linkState(engine, link) === 'active' || linkState(engine, link) === 'partially_paid',
    linkStatus: LINK_STATES[linkState(engine, link)],
    createdDate: ddmmyyyy(link.createdAt),
  };
}

export function paytmRecurringRoutes(scope: FastifyInstance, ctx: RecurringContext): void {
  const { engine, verified, respond, fail } = ctx;

  interface CreateBody {
    requestType?: string;
    mid?: string;
    orderId?: string;
    websiteName?: string;
    callbackUrl?: string;
    subscriptionAmountType?: string;
    subscriptionMaxAmount?: string;
    subscriptionFrequencyUnit?: string;
    subscriptionExpiryDate?: string;
    txnAmount?: { value?: string; currency?: string };
    userInfo?: { custId?: string };
  }

  scope.post<{ Querystring: { mid?: string; orderId?: string }; Body: Signed<CreateBody> }>('/subscription/create', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.query.mid, check.error);
    const { body } = check;
    if (request.query.mid !== body.mid || request.query.orderId !== body.orderId || body.requestType !== 'NATIVE_SUBSCRIPTION') return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
    if (!body.orderId || !/^[\w@.-]{1,50}$/.test(body.orderId) || !body.userInfo?.custId) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
    if (engine.findOrderByReference('paytm', body.orderId)) return respond(reply, body.mid, fail('325', 'Duplicate Order Id'));
    const amountType = body.subscriptionAmountType === 'FIX' ? 'FIXED' : 'VARIABLE';
    const max = rupeesToPaise(body.subscriptionMaxAmount ?? body.txnAmount?.value);
    const auth = rupeesToPaise(body.txnAmount?.value ?? '1.00');
    if (max === null || max < 100 || auth === null || auth < 100) return respond(reply, body.mid, fail('1009', 'Invalid txn amount'));
    const unit = (body.subscriptionFrequencyUnit ?? 'ONDEMAND').toUpperCase();
    const frequency = UNITS[unit];
    if (!frequency) return respond(reply, body.mid, fail('1007', 'Invalid subscriptionFrequencyUnit'));
    if (body.callbackUrl && !isSafeRedirectUrl(body.callbackUrl)) return respond(reply, body.mid, fail('1007', 'Invalid callbackUrl'));
    const endAt = parseDate(body.subscriptionExpiryDate);
    if (body.subscriptionExpiryDate && (endAt === undefined || endAt <= engine.now())) return respond(reply, body.mid, fail('1007', 'Invalid subscriptionExpiryDate'));
    const txnToken = randomBytes(24).toString('hex');
    const subscriptionId = numericId(`subs_${body.orderId}_${txnToken}`, 10);
    createMandate(engine, 'paytm', {
      reference: body.orderId,
      maxAmount: max,
      amountType,
      frequency,
      authAmount: auth,
      ...(endAt !== undefined && { endAt }),
      meta: { txnToken, subscriptionId, frequencyUnit: unit, mid: check.credential.id, custId: body.userInfo.custId, ...(body.callbackUrl && { callbackUrl: body.callbackUrl }) },
    });
    return respond(reply, body.mid, { resultInfo: OK, txnToken, subscriptionId, authenticated: false, isPromoCodeValid: false });
  });

  scope.post<{ Body: Signed<{ mid?: string; subsId?: string }> }>('/subscription/checkStatus', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const mandate = findSubscription(engine, check.body.subsId ?? '');
    if (!mandate || mandate.meta?.mid !== check.body.mid) return respond(reply, check.body.mid, fail('3006', 'Subscription not found'));
    return respond(reply, check.body.mid, subscriptionBody(engine, mandate));
  });

  scope.post<{ Body: Signed<{ mid?: string; orderId?: string; subscriptionId?: string; txnAmount?: { value?: string } }> }>('/subscription/renew', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const { body } = check;
    const mandate = findSubscription(engine, body.subscriptionId ?? '');
    if (!mandate || mandate.meta?.mid !== body.mid) return respond(reply, body.mid, fail('3006', 'Subscription not found'));
    if (!body.orderId || !/^[\w@.-]{1,50}$/.test(body.orderId)) return respond(reply, body.mid, fail('1007', 'Missing mandatory element'));
    const amount = rupeesToPaise(body.txnAmount?.value);
    if (amount === null) return respond(reply, body.mid, fail('1009', 'Invalid txn amount'));
    const result = executeDebit(engine, mandate, { reference: body.orderId, amount, odds: ctx.odds?.() ?? null, random: ctx.random, meta: { mid: body.mid ?? '' } });
    if (!result.ok) return respond(reply, body.mid, result.code === 'duplicate' ? fail('325', 'Duplicate Order Id') : fail(result.code === 'not_active' ? '3004' : '1009', result.message));
    return respond(reply, body.mid, { resultInfo: { resultStatus: 'ACCEPTED', resultCode: '900', resultMsg: 'Renewal request accepted; fetch the result with /v3/order/status' }, orderId: body.orderId, subsId: body.subscriptionId });
  });

  scope.post<{ Body: Signed<{ mid?: string; subsId?: string }> }>('/subscription/cancel', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const mandate = findSubscription(engine, check.body.subsId ?? '');
    if (!mandate || mandate.meta?.mid !== check.body.mid) return respond(reply, check.body.mid, fail('3006', 'Subscription not found'));
    if (mandateState(engine, mandate) === 'revoked') return respond(reply, check.body.mid, fail('3005', 'Subscription already closed'));
    return respond(reply, check.body.mid, subscriptionBody(engine, revokeMandate(engine, mandate)));
  });

  interface LinkCreate {
    mid?: string;
    linkType?: string;
    linkName?: string;
    linkDescription?: string;
    amount?: number | string;
    expiryDate?: string;
    customerContact?: { customerName?: string; customerEmail?: string; customerMobile?: string };
  }

  scope.post<{ Body: Signed<LinkCreate> }>('/link/create', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const { body } = check;
    const linkFail = (msg: string) => ({ resultInfo: { resultStatus: 'FAILED', resultCode: '400', resultMessage: msg } });
    if (body.linkType && body.linkType !== 'FIXED') return respond(reply, body.mid, linkFail('SandPay emulates FIXED links'));
    if (!body.linkName || !/^[\w -]{1,50}$/.test(body.linkName)) return respond(reply, body.mid, linkFail('linkName is mandatory and alphanumeric'));
    if (!body.linkDescription) return respond(reply, body.mid, linkFail('linkDescription is mandatory'));
    const amount = typeof body.amount === 'number' ? rupeesToPaise(body.amount.toFixed(2)) : rupeesToPaise(body.amount);
    if (amount === null || amount < 100) return respond(reply, body.mid, linkFail('amount must be at least 1'));
    const expireAt = parseDate(body.expiryDate);
    if (body.expiryDate && (expireAt === undefined || expireAt <= engine.now())) return respond(reply, body.mid, linkFail('expiryDate must be a future DD/MM/YYYY date'));
    const linkId = String(Number(numericId(`link_${randomBytes(8).toString('hex')}`, 9)) + 100_000_000);
    const link = createLink(engine, 'paytm', {
      reference: `PTLINK${linkId}`,
      amount,
      ...(expireAt !== undefined && { expireAt }),
      meta: { linkId, txnToken: randomBytes(24).toString('hex'), mid: check.credential.id, custId: body.customerContact?.customerMobile ?? 'link', linkType: 'FIXED', linkName: body.linkName, linkDescription: body.linkDescription },
    });
    return respond(reply, body.mid, linkBody(engine, link, ctx.publicUrl()));
  });

  const linkOf = (body: { mid?: string; linkId?: number | string }) => {
    const link = findPaytmLink(engine, String(body.linkId ?? ''));
    return link?.meta?.mid === body.mid ? link : undefined;
  };
  const notFound = { resultInfo: { resultStatus: 'FAILED', resultCode: '404', resultMessage: 'Link not found' } };

  scope.post<{ Body: Signed<{ mid?: string; linkId?: number | string }> }>('/link/fetch', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const link = linkOf(check.body);
    return respond(reply, check.body.mid, link ? linkBody(engine, link, ctx.publicUrl()) : notFound);
  });

  scope.post<{ Body: Signed<{ mid?: string; linkId?: number | string }> }>('/link/fetchTransaction', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const link = linkOf(check.body);
    if (!link) return respond(reply, check.body.mid, notFound);
    const orders = engine.listPayments({ orderId: link.id }).map((p) => ({ orderId: `${link.receipt ?? ''}_${p.id.slice(-6)}`, txnId: txnId(p), txnAmount: (p.amount / 100).toFixed(2), orderStatus: p.captured ? 'SUCCESS' : p.status === 'failed' ? 'FAILURE' : 'PENDING', txnDate: ddmmyyyy(p.createdAt) }));
    return respond(reply, check.body.mid, { resultInfo: { resultStatus: 'SUCCESS', resultCode: '200', resultMessage: 'Success' }, linkId: Number(link.meta?.linkId ?? 0), orders });
  });

  scope.post<{ Body: Signed<{ mid?: string; linkId?: number | string }> }>('/link/expire', (request, reply) => {
    const check = verified(request.body ?? {});
    if (!check.ok) return respond(reply, request.body?.body?.mid, check.error);
    const link = linkOf(check.body);
    if (!link) return respond(reply, check.body.mid, notFound);
    if (linkState(engine, link) !== 'active') return respond(reply, check.body.mid, { resultInfo: { resultStatus: 'FAILED', resultCode: '400', resultMessage: 'Only active, unpaid links can be expired' } });
    return respond(reply, check.body.mid, linkBody(engine, cancelLink(engine, link), ctx.publicUrl()));
  });
}
