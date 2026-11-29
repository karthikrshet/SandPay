// Routes for the hosted payment page. Each gateway provider registers its own page under
// /_sandpay/pay/<gateway>/:token and decides how the customer returns (redirect, auto-post
// form or a result page); this module handles rendering, input and the payment attempt.
import formbody from '@fastify/formbody';
import { EngineError, type Engine, type GatewayId, type Order, type Payment, type PaymentMethod } from '@sandpay/core';
import { chaosOf, findOutcome, HOSTED_PAGE_CSP, resolveOutcome, rollOutcome, type OutcomeOdds, type TestOutcome } from '@sandpay/gateway-kit';
import { isValidVpa } from '@sandpay/upi';
import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { AUTOPOST_SCRIPT, PAY_CSS, PAY_SCRIPT } from './assets.ts';
import { renderPayPage, renderResultPage } from './page.ts';

export const PAY_PREFIX = '/_sandpay/pay';

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'content-security-policy': HOSTED_PAGE_CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
};

export interface HostedSession {
  order: Order;
  /** The gateway's own reference for the order, shown on the page. */
  reference: string;
  merchantName?: string;
}

export interface CompleteContext {
  order: Order;
  payment: Payment;
  outcome: TestOutcome;
  request: FastifyRequest;
  reply: FastifyReply;
}

export interface HostedCheckoutOptions {
  gateway: GatewayId;
  engine: Engine;
  /** Finds the order behind the token in the page URL; null renders a 404 page. */
  resolve(token: string): HostedSession | null;
  /** Sends the customer back after the attempt (redirect, auto-post or result page). */
  complete(context: CompleteContext): unknown;
  /** Odds for the "Auto" outcome; the option is hidden when omitted. */
  odds?: () => OutcomeOdds | null;
  random?: { next(): number };
}

const METHODS: readonly PaymentMethod[] = ['upi', 'card', 'netbanking', 'wallet'];

interface PayForm {
  method?: string;
  outcome?: string;
  vpa?: string;
  card_number?: string;
  bank?: string;
  wallet?: string;
}

const html = (reply: FastifyReply, status: number, body: string) => reply.code(status).headers(SECURITY_HEADERS).type('text/html; charset=utf-8').send(body);

/** Static assets shared by every gateway's page. Register once per server. */
export const hostedAssets: FastifyPluginCallback = (app, _options, done) => {
  const asset = (type: string, body: string) => (_request: FastifyRequest, reply: FastifyReply) =>
    reply.headers({ 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=300' }).type(type).send(body);
  app.get(`${PAY_PREFIX}/assets/pay.css`, asset('text/css; charset=utf-8', PAY_CSS));
  app.get(`${PAY_PREFIX}/assets/pay.js`, asset('application/javascript; charset=utf-8', PAY_SCRIPT));
  app.get(`${PAY_PREFIX}/assets/autopost.js`, asset('application/javascript; charset=utf-8', AUTOPOST_SCRIPT));
  done();
};

export async function registerHostedCheckout(app: FastifyInstance, options: HostedCheckoutOptions): Promise<void> {
  const { gateway, engine } = options;
  const path = `${PAY_PREFIX}/${gateway}/:token`;

  await app.register(async (scope) => {
    // Forms post urlencoded bodies; JSON stays the default elsewhere.
    await scope.register(formbody, { bodyLimit: 16_384 });

    const page = (session: HostedSession, token: string, error: string | null = null) =>
      renderPayPage({
        gateway,
        order: session.order,
        reference: session.reference,
        merchantName: session.merchantName ?? 'SandPay Demo Store',
        action: `${PAY_PREFIX}/${gateway}/${encodeURIComponent(token)}`,
        simulator: Boolean(options.odds?.()),
        error,
      });

    scope.get<{ Params: { token: string } }>(path, (request, reply) => {
      const session = options.resolve(request.params.token);
      if (!session) return html(reply, 404, renderResultPage('fail', 'Payment page not found', 'This payment link is invalid or has expired.'));
      if (session.order.status === 'paid') return html(reply, 200, renderResultPage('ok', 'Already paid', 'This order has already been paid.'));
      return html(reply, 200, page(session, request.params.token));
    });

    scope.post<{ Params: { token: string }; Body: PayForm }>(path, async (request, reply) => {
      const session = options.resolve(request.params.token);
      if (!session) return html(reply, 404, renderResultPage('fail', 'Payment page not found', 'This payment link is invalid or has expired.'));
      const form = request.body ?? {};
      const method = METHODS.includes(form.method as PaymentMethod) ? (form.method as PaymentMethod) : 'upi';
      const vpa = form.vpa?.trim() || null;
      if (method === 'upi' && vpa && !isValidVpa(vpa)) return html(reply, 400, page(session, request.params.token, 'That UPI ID does not look right. Try success@sandpay.'));

      const odds = options.odds?.() ?? null;
      const chosen =
        form.outcome === 'auto' && odds && options.random
          ? rollOutcome(odds, options.random)
          : resolveOutcome({ outcomeId: form.outcome ?? 'success', method, vpa, cardNumber: form.card_number ?? null });
      // pending / late_success: whatever the customer does, the bank does not answer yet.
      // A cancel still cancels, as it would in the real app.
      const chaos = chaosOf(session.order);
      const holdBack = (chaos === 'pending' || chaos === 'late_success') && chosen.id !== 'cancelled';
      const outcome = holdBack ? (findOutcome('pending') ?? chosen) : chosen;

      let payment: Payment;
      try {
        // double_payment: another attempt (the customer retried in a second app) is
        // authorized just before this one captures. The merchant must refund or void it.
        if (chaos === 'double_payment' && outcome.id === 'success') {
          engine.attemptPayment({ orderId: session.order.id, method: 'upi', outcome: { kind: 'authorize_only' }, vpa: vpa ?? 'success@sandpay' });
        }
        payment = engine.attemptPayment({
          orderId: session.order.id,
          method,
          outcome: outcome.outcome,
          vpa: method === 'upi' ? (vpa ?? 'success@sandpay') : null,
          bank: method === 'netbanking' ? (form.bank ?? 'HDFC') : null,
          wallet: method === 'wallet' ? (form.wallet ?? 'paytm') : null,
        });
      } catch (error) {
        if (error instanceof EngineError) return html(reply, 409, renderResultPage('fail', 'Payment not possible', error.message));
        throw error;
      }
      return options.complete({ order: engine.getOrder(session.order.id), payment, outcome, request, reply });
    });
  });
}

/** Default completion when a gateway has no return URL: a result page. */
export function sendResultPage(reply: FastifyReply, payment: Payment): FastifyReply {
  if (payment.status === 'captured' || payment.status === 'authorized') return html(reply, 200, renderResultPage('ok', 'Payment successful', `Payment ${payment.id} succeeded.`));
  if (payment.status === 'created') return html(reply, 200, renderResultPage('pending', 'Payment pending', 'The bank has not confirmed yet. Your app should poll the status API.'));
  return html(reply, 200, renderResultPage('fail', 'Payment failed', payment.error?.description ?? 'The payment failed.'));
}

/** Redirects the customer to an http(s) URL after the attempt. */
export function redirectTo(reply: FastifyReply, url: string): FastifyReply {
  return reply.headers({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }).redirect(url, 303);
}

/** Sends the auto-post page (PayU, Paytm). */
export function sendHtml(reply: FastifyReply, body: string, status = 200): FastifyReply {
  return html(reply, status, body);
}
