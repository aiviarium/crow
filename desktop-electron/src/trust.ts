import crypto from 'node:crypto';
import { isHex64 } from './connect-uri';

// keyID is how a module signature names its key (spec 9.5): the first 16 bytes of the key's SHA-256, in hex.
export function keyID(keyHex: string): string {
  const trimmed = keyHex.trim();
  if (!isHex64(trimmed)) {
    return '';
  }
  const sum = crypto.createHash('sha256').update(Buffer.from(trimmed, 'hex')).digest();
  return sum.subarray(0, 16).toString('hex');
}

export function sameKeys(a: string[] | undefined, b: string[] | undefined): boolean {
  const xs = a ?? [];
  const ys = b ?? [];
  if (xs.length !== ys.length) return false;
  return xs.every((k) => ys.includes(k));
}
