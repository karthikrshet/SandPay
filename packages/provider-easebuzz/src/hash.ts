// Easebuzz's SHA-512 hashes (lowercase hex, pipe-joined, salt at one end):
//   request:  key|txnid|amount|productinfo|firstname|email|udf1…udf10|salt
//   response: salt|status|udf10…udf1|email|firstname|productinfo|amount|txnid|key
//   APIs:     the fields of each call, then salt
import { safeEqual, sha512Hex } from '@sandpay/gateway-kit';

export type HashFields = {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
} & Partial<Record<string, string>>;

export const UDFS = ['udf1', 'udf2', 'udf3', 'udf4', 'udf5', 'udf6', 'udf7', 'udf8', 'udf9', 'udf10'] as const;
const udfs = (f: Partial<Record<string, string>>) => UDFS.map((u) => f[u] ?? '');

export const requestHash = (f: HashFields, salt: string): string => sha512Hex([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, ...udfs(f), salt].join('|'));

export const responseHash = (f: HashFields & { status: string }, salt: string): string =>
  sha512Hex([salt, f.status, ...udfs(f).reverse(), f.email, f.firstname, f.productinfo, f.amount, f.txnid, f.key].join('|'));

/** sha512(field1|field2|…|salt) for the transaction and refund APIs. */
export const apiHash = (fields: readonly string[], salt: string): string => sha512Hex([...fields, salt].join('|'));

export const hashMatches = (given: string | undefined, expected: string): boolean => typeof given === 'string' && safeEqual(given.toLowerCase(), expected);
