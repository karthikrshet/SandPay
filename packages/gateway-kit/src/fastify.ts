// Fastify glue every gateway provider shares: API fault injection (429/500/latency/reset)
// and the per-order status chaos presets. Each provider supplies its own error envelope.
import { NO_API_FAULTS, pickApiFault, type ApiFaultKind, type ApiFaults, type Order } from '@sandpay/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { chaosOf, STATUS_TIMEOUT_MS } from './chaos.ts';

export interface FaultHookOptions {
  faults: () => ApiFaults;
  random: { next(): number };
  /** Sends the gateway's own 429 or 500 body. */
  sendFault: (reply: FastifyReply, kind: Exclude<ApiFaultKind, 'reset'>) => void;
}

/** Adds a preHandler that injects API faults before any handler runs (state never changes). */
export function installApiFaults(app: FastifyInstance, options: FaultHookOptions): void {
  app.addHook('preHandler', (_request, reply, next) => {
    const faults = options.faults() ?? NO_API_FAULTS;
    const kind = pickApiFault(faults, options.random);
    const finish = () => {
      if (kind === 'reset') reply.raw.destroy();
      else if (kind) options.sendFault(reply, kind);
      else next();
    };
    if (faults.delayMs > 0) setTimeout(finish, faults.delayMs);
    else finish();
  });
}

export interface StatusChaosOptions {
  /** Sends the gateway's 504 body after the timeout. */
  sendTimeout: (reply: FastifyReply) => void;
  /** Overrides the hold time (tests). */
  timeoutMs?: number;
}

/**
 * Applies status_timeout and status_reset to a status request. Returns true when the reply
 * has been taken over, in which case the handler must return the reply without sending.
 */
export function applyStatusChaos(order: Order | null | undefined, reply: FastifyReply, options: StatusChaosOptions): boolean {
  const chaos = chaosOf(order);
  if (chaos === 'status_reset') {
    reply.raw.destroy();
    return true;
  }
  if (chaos === 'status_timeout') {
    setTimeout(() => options.sendTimeout(reply), options.timeoutMs ?? STATUS_TIMEOUT_MS);
    return true;
  }
  return false;
}
