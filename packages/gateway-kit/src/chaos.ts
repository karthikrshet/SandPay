// Chaos presets: one switch per order that reproduces a production failure mode.
// The preset is stored on the order (meta.chaos), so it survives restarts and shows in
// the dashboard. The server applies it; this module only defines and reads presets.
import type { Order } from '@sandpay/core';

export const CHAOS_PRESET_IDS = ['pending', 'late_success', 'duplicate_webhook', 'missing_webhook', 'late_webhook', 'status_timeout', 'status_reset', 'double_payment', 'refund_fails'] as const;
export type ChaosPresetId = (typeof CHAOS_PRESET_IDS)[number];

export interface ChaosPreset {
  id: ChaosPresetId;
  label: string;
  /** What your app will see, in one line. */
  effect: string;
}

/** Emulator seconds before a late_success payment flips from pending to success. */
export const LATE_SUCCESS_AFTER_SECONDS = 30;
/** How long status_timeout holds a status request before answering 504. */
export const STATUS_TIMEOUT_MS = 3_000;
/** How long late_webhook holds webhooks, so the browser redirect wins the race. */
export const LATE_WEBHOOK_MS = 15_000;

export const CHAOS_PRESETS: readonly ChaosPreset[] = [
  { id: 'pending', label: 'Stuck in pending', effect: 'Every payment stays PENDING until you resolve it from the dashboard.' },
  { id: 'late_success', label: 'Success arrives late', effect: `Payment is PENDING, then succeeds ${LATE_SUCCESS_AFTER_SECONDS}s later (emulator time).` },
  { id: 'duplicate_webhook', label: 'Duplicate webhook', effect: 'Every webhook for this order is delivered twice with the same id.' },
  { id: 'missing_webhook', label: 'Webhook never arrives', effect: 'No webhook is sent for this order; only the status API knows.' },
  { id: 'late_webhook', label: 'Redirect beats the webhook', effect: `Webhooks wait ${LATE_WEBHOOK_MS / 1000}s, so the customer is back on your site before the server knows.` },
  { id: 'status_timeout', label: 'Status API times out', effect: `Status checks for this order hang ${STATUS_TIMEOUT_MS / 1000}s, then answer 504.` },
  { id: 'status_reset', label: 'Status API drops the connection', effect: 'Status checks for this order are cut off mid-request (network failure).' },
  { id: 'double_payment', label: 'Customer pays twice', effect: 'A second payment races the first; one captures, the other stays authorized for you to refund.' },
  { id: 'refund_fails', label: 'Refund fails', effect: 'Refunds on this order are accepted, then fail during processing.' },
];

export const isChaosPresetId = (value: unknown): value is ChaosPresetId =>
  typeof value === 'string' && (CHAOS_PRESET_IDS as readonly string[]).includes(value);

/** The chaos preset on an order, if any. */
export function chaosOf(order: Pick<Order, 'meta'> | null | undefined): ChaosPresetId | null {
  const value = order?.meta?.chaos;
  return isChaosPresetId(value) ? value : null;
}

/** Order meta keys reserved by SandPay. Providers must not overwrite them from requests. */
export const CHAOS_META_KEY = 'chaos';
