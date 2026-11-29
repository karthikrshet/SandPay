// Numeric gateway ids (Cashfree cf_payment_id, PayU mihpayid, Paytm TXNID) derived from
// engine ids, so they are stable across restarts and replays.

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** A stable number with `digits` digits (no leading zero) derived from an engine id. */
export function numericId(id: string, digits = 10): string {
  const span = 9n * 10n ** BigInt(digits - 1);
  const floor = 10n ** BigInt(digits - 1);
  let value = 0n;
  for (const char of id.slice(id.indexOf('_') + 1)) value = (value * 62n + BigInt(Math.max(0, ALPHABET.indexOf(char)))) % span;
  return String(floor + value);
}

/** "2026-11-29 23:59:01" in IST, the timestamp format PayU and Paytm use. */
export function istDateTime(unixSeconds: number): string {
  return new Date((unixSeconds + 19_800) * 1000).toISOString().slice(0, 19).replace('T', ' ');
}
