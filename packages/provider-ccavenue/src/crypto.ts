// CCAvenue's encryption: AES-128-CBC with key = MD5(working key) and IV = bytes 0x00…0x0f,
// hex-encoded. Every request (encRequest, enc_request) and response (encResp,
// enc_response) uses it; there is no separate signature.
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';

const IV = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
const keyOf = (workingKey: string): Buffer => createHash('md5').update(workingKey, 'utf8').digest();

export function encrypt(plain: string, workingKey: string): string {
  const cipher = createCipheriv('aes-128-cbc', keyOf(workingKey), IV);
  return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('hex');
}

export function decrypt(hex: string, workingKey: string): string {
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(hex)) throw new Error('not hex');
  const decipher = createDecipheriv('aes-128-cbc', keyOf(workingKey), IV);
  return Buffer.concat([decipher.update(Buffer.from(hex, 'hex')), decipher.final()]).toString('utf8');
}

/** Decrypts, or null when the key is wrong or the data was tampered with. */
export function tryDecrypt(hex: string | undefined, workingKey: string): string | null {
  if (!hex) return null;
  try {
    return decrypt(hex, workingKey);
  } catch {
    return null;
  }
}

/** CCAvenue's merchant data format: key=value&key=value (values URL-encoded). */
export const toParams = (fields: Record<string, string>): string => new URLSearchParams(fields).toString();
export const fromParams = (text: string): Record<string, string> => Object.fromEntries(new URLSearchParams(text));
