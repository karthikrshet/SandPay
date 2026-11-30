// Zaakpay checksums: HMAC-SHA256 (hex) with the merchant secret.
//   Transaction requests and responses: over "name=value&" for each non-empty field,
//   sorted by name (checksum itself excluded).
//   checkTxn / updateTxn: over the raw `data` JSON string.
import { hmacSha256Hex, safeEqual } from '@sandpay/gateway-kit';

export const checksumString = (fields: Readonly<Record<string, string | undefined>>): string =>
  Object.keys(fields)
    .filter((k) => k !== 'checksum' && fields[k] !== undefined && fields[k] !== '')
    .sort()
    .map((k) => `${k}=${fields[k] ?? ''}&`)
    .join('');

export const fieldsChecksum = (fields: Readonly<Record<string, string | undefined>>, secret: string): string => hmacSha256Hex(checksumString(fields), secret);

export const dataChecksum = (data: string, secret: string): string => hmacSha256Hex(data, secret);

export const checksumMatches = (given: string | undefined, expected: string): boolean => !!given && safeEqual(given.toLowerCase(), expected);
