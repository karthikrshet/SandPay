// Airpay hashing (approximate; modelled on Airpay's PHP kit):
//   privatekey = sha256(secret@username:|:password)
//   key        = sha256(username~:~password)
//   checksum   = sha256(key@<fields joined>YYYY-MM-DD)   (date in IST)
//   ap_SecureHash on responses = crc32 of
//     TRANSACTIONID:APTRANSACTIONID:AMOUNT:TRANSACTIONSTATUS:MESSAGE:mercid:username
import { safeEqual, sha256Hex } from '@sandpay/gateway-kit';

export interface AirpayCredential {
  mercid: string;
  username: string;
  password: string;
  secret: string;
}

export const privateKey = (c: AirpayCredential): string => sha256Hex(`${c.secret}@${c.username}:|:${c.password}`);
export const checksumKey = (c: AirpayCredential): string => sha256Hex(`${c.username}~:~${c.password}`);

/** The IST calendar date for an epoch-seconds time. */
export const istDate = (seconds: number): string => new Date((seconds + 5.5 * 3600) * 1000).toISOString().slice(0, 10);

export const checksum = (c: AirpayCredential, parts: readonly string[], seconds: number): string => sha256Hex(`${checksumKey(c)}@${parts.join('')}${istDate(seconds)}`);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(input: string): number {
  let crc = 0xffffffff;
  for (const byte of Buffer.from(input, 'utf8')) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export const secureHash = (fields: { TRANSACTIONID: string; APTRANSACTIONID: string; AMOUNT: string; TRANSACTIONSTATUS: string; MESSAGE: string }, c: AirpayCredential): string =>
  String(crc32([fields.TRANSACTIONID, fields.APTRANSACTIONID, fields.AMOUNT, fields.TRANSACTIONSTATUS, fields.MESSAGE, c.mercid, c.username].join(':')));

export const hashMatches = (given: string | undefined, expected: string): boolean => !!given && safeEqual(given.toLowerCase(), expected.toLowerCase());
