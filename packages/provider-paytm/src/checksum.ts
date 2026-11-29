// Paytm checksums, compatible with the official paytmchecksum library:
//   signature = base64(AES-128-CBC(sha256(data + "|" + salt) + salt, merchantKey, IV))
// with a fixed IV and a random 4-character salt. Form posts sign their params as the values
// joined by "|" in key order (CHECKSUMHASH excluded); JSON APIs sign the exact body string.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { safeEqual, sha256Hex } from '@sandpay/gateway-kit';

const IV = '@@@@&&&&####$$$$';

function cipherKey(merchantKey: string): Buffer {
  const key = Buffer.from(merchantKey, 'utf8');
  if (key.length !== 16) throw new Error('Paytm merchant keys must be 16 bytes (AES-128)');
  return key;
}

export function encrypt(input: string, merchantKey: string): string {
  const cipher = createCipheriv('aes-128-cbc', cipherKey(merchantKey), IV);
  return Buffer.concat([cipher.update(input, 'utf8'), cipher.final()]).toString('base64');
}

export function decrypt(encrypted: string, merchantKey: string): string {
  const decipher = createDecipheriv('aes-128-cbc', cipherKey(merchantKey), IV);
  return Buffer.concat([decipher.update(encrypted, 'base64'), decipher.final()]).toString('utf8');
}

/** The string a params object is signed as: values in key order, joined by "|". */
export function paramsString(params: Record<string, string | number | boolean | null | undefined>): string {
  return Object.keys(params)
    .filter((key) => key !== 'CHECKSUMHASH')
    .sort()
    .map((key) => {
      const value = params[key];
      return value === null || value === undefined || String(value).toLowerCase() === 'null' ? '' : String(value);
    })
    .join('|');
}

const hashWithSalt = (data: string, salt: string): string => sha256Hex(`${data}|${salt}`) + salt;

/** Paytm's salt: 4 base64 characters from 3 random bytes. */
export const randomSalt = (): string => randomBytes(3).toString('base64');

export type SignableParams = Record<string, string | number | boolean | null | undefined>;

export function generateSignature(data: string | SignableParams, merchantKey: string, salt = randomSalt()): string {
  const text = typeof data === 'string' ? data : paramsString(data);
  return encrypt(hashWithSalt(text, salt), merchantKey);
}

export function verifySignature(data: string | SignableParams, merchantKey: string, signature: string | undefined): boolean {
  if (!signature) return false;
  try {
    const decrypted = decrypt(signature, merchantKey);
    const salt = decrypted.slice(-4);
    const text = typeof data === 'string' ? data : paramsString(data);
    return safeEqual(decrypted, hashWithSalt(text, salt));
  } catch {
    return false;
  }
}
