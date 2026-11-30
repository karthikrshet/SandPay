// Stripe sends form bodies with bracket keys: metadata[order]=1, line_items[0][quantity]=2,
// payment_method_types[]=card. This turns a flat parsed form into nested objects/arrays.
export type StripeValue = string | StripeValue[] | { [key: string]: StripeValue };
export type StripeParams = Record<string, StripeValue>;

const isIndex = (key: string) => key === '' || /^\d+$/.test(key);
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

export function nestForm(flat: Readonly<Record<string, string | string[] | undefined>>): StripeParams {
  const root: StripeParams = {};
  for (const [rawKey, rawValue] of Object.entries(flat)) {
    if (rawValue === undefined) continue;
    const path = [rawKey.replace(/\[.*$/, ''), ...[...rawKey.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1] ?? '')];
    if (path.some((p) => FORBIDDEN.has(p))) continue;
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      let node: StripeParams | StripeValue[] = root;
      path.forEach((key, i) => {
        const last = i === path.length - 1;
        const nextIsIndex = !last && isIndex(path[i + 1] ?? '');
        if (Array.isArray(node)) {
          const index = key === '' ? node.length : Number(key);
          if (last) node[index] = value;
          else node = (node[index] ??= nextIsIndex ? [] : {}) as StripeParams | StripeValue[];
        } else if (last) {
          node[key] = value;
        } else {
          node = (node[key] ??= nextIsIndex ? [] : {}) as StripeParams | StripeValue[];
        }
      });
    }
  }
  return root;
}

export const str = (v: StripeValue | undefined): string | undefined => (typeof v === 'string' ? v : undefined);
export const obj = (v: StripeValue | undefined): StripeParams => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
export const list = (v: StripeValue | undefined): StripeValue[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

/** metadata[...] as a flat string map (Stripe allows up to 50 keys). */
export function metadataOf(v: StripeValue | undefined): Record<string, string> | string {
  const entries = Object.entries(obj(v)).filter((e): e is [string, string] => typeof e[1] === 'string');
  if (entries.length > 50) return 'metadata can have at most 50 keys';
  if (entries.some(([k, val]) => k.length > 40 || val.length > 500)) return 'metadata keys are limited to 40 characters and values to 500';
  return Object.fromEntries(entries);
}
