/// <reference lib="dom" />
// Module publisher trust, for the sign-in flow's trust step and the notice about blocked modules.
//
// A hub says who signs its web modules in GET /sparrow/auth ("modules": publisher and keys). A key's fingerprint
// is its key ID (spec 9.5): the first 16 bytes of the key's SHA-256, which module signatures carry, so the
// fingerprint shown when linking is the one a blocked module names.

export interface ModuleRejectionLike {
  facet: string;
  reason: string;
  keyId?: string;
}

const HEX64 = /^[0-9a-f]{64}$/;

/** Splits one hex key or several (commas or spaces) into lower-case keys; anything else is dropped. */
export function splitKeys(s: string | readonly string[] | undefined): string[] {
  const parts = typeof s === 'string' ? s.split(/[\s,]+/) : [...(s ?? [])];
  const out: string[] = [];
  for (const p of parts) {
    const k = p.trim().toLowerCase();
    if (HEX64.test(k) && !out.includes(k)) out.push(k);
  }
  return out;
}

/** The key ID of a hex Ed25519 key, in hex. */
export async function keyIdOf(keyHex: string): Promise<string> {
  const bytes = new Uint8Array(keyHex.match(/../g)!.map((b) => parseInt(b, 16)));
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(sum.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A fingerprint in groups of four, easier to read aloud and compare. */
export function formatFingerprint(id: string): string {
  return (id.match(/.{1,4}/g) ?? []).join(' ');
}

export interface BlockedGroup {
  /** The facet prefix the modules came under: '' for the hub in use, '<link id>/' for a linked hub. */
  prefix: string;
  keyId: string;
  count: number;
}

/** Groups the modules refused for unknown_key by where they came from and the key they name. */
export function blockedModules(rejected: readonly ModuleRejectionLike[], linkIds: readonly string[]): BlockedGroup[] {
  const groups = new Map<string, BlockedGroup>();
  for (const r of rejected) {
    if (r.reason !== 'unknown_key' || !r.keyId) continue;
    const link = linkIds.find((id) => r.facet.startsWith(id + '/'));
    const prefix = link ? link + '/' : '';
    const k = prefix + '\u0000' + r.keyId;
    const g = groups.get(k) ?? { prefix, keyId: r.keyId, count: 0 };
    g.count++;
    groups.set(k, g);
  }
  return [...groups.values()];
}
