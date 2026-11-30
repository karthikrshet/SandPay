// Smart routing with failover. For each payment the router walks the gateways in priority
// order; on each it retries retryable failures with backoff, then fails over to the next.
// A per-gateway circuit breaker skips a gateway after `failureThreshold` consecutive failed
// payments, for `cooldownMs`, then lets one trial request through (half-open).
// Non-retryable errors (4xx: our bug) stop the payment instead of hiding it.
import { GatewayError } from './gateways.js';

export function createRouter({ gateways, retries = 2, timeoutMs = 3000, backoffMs = 100, failureThreshold = 3, cooldownMs = 30_000, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} }) {
  const breakers = new Map(gateways.map((g) => [g.name, { failures: 0, openUntil: 0 }]));

  const state = (name) => {
    const b = breakers.get(name);
    if (b.openUntil === 0) return 'closed';
    return now() >= b.openUntil ? 'half-open' : 'open';
  };

  async function tryGateway(gateway, payment) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await gateway.createCheckout(payment, timeoutMs);
      } catch (error) {
        if (!(error instanceof GatewayError) || !error.retryable) throw error;
        lastError = error;
        log({ type: 'retry', gateway: gateway.name, attempt: attempt + 1, error: error.message });
        if (attempt < retries) await sleep(backoffMs * 2 ** attempt);
      }
    }
    throw lastError;
  }

  async function createPayment(payment) {
    const tried = [];
    for (const gateway of gateways) {
      const b = breakers.get(gateway.name);
      const s = state(gateway.name);
      if (s === 'open') {
        tried.push({ gateway: gateway.name, skipped: 'circuit open' });
        continue;
      }
      try {
        const result = await tryGateway(gateway, payment);
        b.failures = 0;
        b.openUntil = 0;
        log({ type: 'routed', gateway: gateway.name, reference: payment.reference });
        return { ...result, tried };
      } catch (error) {
        if (!(error instanceof GatewayError) || !error.retryable) throw error;
        b.failures += 1;
        if (s === 'half-open' || b.failures >= failureThreshold) b.openUntil = now() + cooldownMs;
        tried.push({ gateway: gateway.name, error: error.message });
        log({ type: 'failover', from: gateway.name, error: error.message });
      }
    }
    const error = new Error(`all gateways failed: ${tried.map((t) => `${t.gateway} (${t.error ?? t.skipped})`).join(', ')}`);
    error.tried = tried;
    throw error;
  }

  return { createPayment, breakerState: state };
}
