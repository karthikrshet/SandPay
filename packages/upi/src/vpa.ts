// UPI virtual payment addresses (VPAs): "name@handle". The rules follow what NPCI-backed
// apps accept in practice: 2–256 chars before @, a 2–64 char alphabetic handle.

const VPA = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export interface ParsedVpa {
  handle: string;
  username: string;
  /** Lower-cased, trimmed form used for comparisons. */
  normalized: string;
}

export function parseVpa(raw: string): ParsedVpa | null {
  const value = raw.trim();
  if (!VPA.test(value)) return null;
  const at = value.lastIndexOf('@');
  const normalized = value.toLowerCase();
  return { username: normalized.slice(0, at), handle: normalized.slice(at + 1), normalized };
}

export const isValidVpa = (raw: string): boolean => parseVpa(raw) !== null;

/** Masks a VPA for display and logs: "ka****@okhdfc". */
export function maskVpa(raw: string): string {
  const parsed = parseVpa(raw);
  if (!parsed) return '****';
  const visible = parsed.username.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(4, parsed.username.length - 2))}@${parsed.handle}`;
}

/** Well-known handles, so the hosted page can show which app the VPA belongs to. */
export const KNOWN_HANDLES: Readonly<Record<string, string>> = {
  ybl: 'PhonePe',
  ibl: 'PhonePe',
  axl: 'PhonePe',
  paytm: 'Paytm',
  ptyes: 'Paytm',
  ptaxis: 'Paytm',
  okhdfcbank: 'Google Pay',
  okicici: 'Google Pay',
  oksbi: 'Google Pay',
  okaxis: 'Google Pay',
  apl: 'Amazon Pay',
  upi: 'BHIM',
  sandpay: 'SandPay test',
  razorpay: 'Razorpay test',
};

export function appForVpa(raw: string): string | null {
  const parsed = parseVpa(raw);
  return parsed ? (KNOWN_HANDLES[parsed.handle] ?? null) : null;
}
