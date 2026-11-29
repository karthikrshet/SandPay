// PayU's SHA-512 hashes. The request hash proves the merchant built the form; the
// response (reverse) hash proves the result came from PayU; the API hash signs
// postservice commands. All are lowercase hex, pipe-joined, with the salt at one end.
import { safeEqual, sha512Hex } from '@sandpay/gateway-kit';

export interface HashFields {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
}

const udfs = (f: Partial<HashFields>) => [f.udf1 ?? '', f.udf2 ?? '', f.udf3 ?? '', f.udf4 ?? '', f.udf5 ?? ''];

/** sha512(key|txnid|amount|productinfo|firstname|email|udf1|…|udf5||||||SALT) */
export const requestHash = (f: HashFields, salt: string): string =>
  sha512Hex([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, ...udfs(f), '', '', '', '', '', salt].join('|'));

/** sha512(SALT|status||||||udf5|…|udf1|email|firstname|productinfo|amount|txnid|key) */
export const responseHash = (f: HashFields & { status: string }, salt: string): string =>
  sha512Hex([salt, f.status, '', '', '', '', '', ...udfs(f).reverse(), f.email, f.firstname, f.productinfo, f.amount, f.txnid, f.key].join('|'));

/** sha512(key|command|var1|SALT) for /merchant/postservice commands. */
export const commandHash = (key: string, command: string, var1: string, salt: string): string => sha512Hex([key, command, var1, salt].join('|'));

export const hashMatches = (given: string | undefined, expected: string): boolean => typeof given === 'string' && safeEqual(given.toLowerCase(), expected);
