// Gateway outage mode: take one whole gateway down, or degrade it, while the others keep
// working. This is what failover code must survive: PhonePe returning 5xx for ten minutes
// while Cashfree is fine.
import { NO_API_FAULTS, type ApiFaults } from '@sandpay/core';

export const OUTAGE_MODES = ['up', 'degraded', 'down'] as const;
export type OutageMode = (typeof OUTAGE_MODES)[number];

export const OUTAGE_LABELS: Record<OutageMode, string> = {
  up: 'Up',
  degraded: 'Degraded: slow, half the calls fail',
  down: 'Down: every call fails',
};

export const isOutageMode = (value: unknown): value is OutageMode => typeof value === 'string' && (OUTAGE_MODES as readonly string[]).includes(value);

/** API faults an outage adds on top of the server-wide ones. */
export function outageFaults(mode: OutageMode | undefined): ApiFaults {
  switch (mode) {
    case 'degraded':
      return { ...NO_API_FAULTS, serverErrorRate: 0.5, delayMs: 2_000 };
    case 'down':
      return { ...NO_API_FAULTS, serverErrorRate: 1 };
    default:
      return NO_API_FAULTS;
  }
}

/** The stronger of two fault settings: higher rates win, delays add up. */
export function mergeFaults(a: ApiFaults, b: ApiFaults): ApiFaults {
  return {
    rateLimitRate: Math.max(a.rateLimitRate, b.rateLimitRate),
    serverErrorRate: Math.max(a.serverErrorRate, b.serverErrorRate),
    resetRate: Math.max(a.resetRate ?? 0, b.resetRate ?? 0),
    delayMs: a.delayMs + b.delayMs,
  };
}

/** "phonepe=down,cashfree=degraded" (the CLI's --outage flag). */
export function parseOutages(text: string): Record<string, OutageMode> {
  const out: Record<string, OutageMode> = {};
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [gateway, mode] = part.split('=');
    if (!gateway || !isOutageMode(mode)) throw new RangeError(`"${part}" should look like gateway=up|degraded|down`);
    out[gateway.toLowerCase()] = mode;
  }
  return out;
}
