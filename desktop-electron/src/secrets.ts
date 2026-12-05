import type { DesktopConfig, PeerConfig } from './types.js';

// SecretBox seals a string so that only this user's session on this machine can read it back. The Electron build
// backs it with the OS keychain (safeStorage); tests give a fake one.
export interface SecretBox {
  seal(plain: string): string;
  open(sealed: string): string;
}

export const SEALED_PREFIX = 'safe:v1:';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(data: Buffer): string;
  // Linux only: 'basic_text' means no keyring was found and the "encryption" is a fixed key anyone can read.
  getSelectedStorageBackend?: () => string;
}

// safeStorageBox returns a box over Electron's safeStorage, or null when the machine has no keychain to seal with (a
// Linux without a Secret Service or kwallet). The caller then keeps the 0600 config file, as before.
export function safeStorageBox(ss: SafeStorageLike): SecretBox | null {
  try {
    if (!ss.isEncryptionAvailable()) return null;
    if (ss.getSelectedStorageBackend?.() === 'basic_text') return null;
  } catch {
    return null;
  }
  return {
    seal: (plain) => SEALED_PREFIX + ss.encryptString(plain).toString('base64'),
    open: (sealed) => ss.decryptString(Buffer.from(sealed.slice(SEALED_PREFIX.length), 'base64')),
  };
}

type Holder = Record<string, unknown>;

// secretHolders lists every object of the config that carries secret fields, with the names of those fields.
function secretHolders(cfg: DesktopConfig): Array<[Holder, string[]]> {
  const out: Array<[Holder, string[]]> = [];
  const peer = (p: PeerConfig | undefined) => {
    if (p) out.push([p as unknown as Holder, ['credential', 'webAuthHeader']]);
  };
  if (cfg.remote) out.push([cfg.remote as unknown as Holder, ['token']]);
  for (const p of cfg.peers ?? []) peer(p);
  for (const p of cfg.savedProfiles ?? []) {
    out.push([p as unknown as Holder, ['token', 'refreshToken']]);
    peer(p.peer);
  }
  return out;
}

// lockedSecrets holds the sealed values openConfig could not open because no keychain was available. They are out of
// the live config, so nothing uses them as a token, and sealConfig writes them back unchanged, so a start without a
// keychain does not erase the sign-ins sealed on an earlier one.
const lockedSecrets = new WeakMap<object, Record<string, string>>();

// sealConfig returns a copy of cfg with every secret field sealed (or, without a box, left as it is), and every
// value that is locked away put back as it was read.
export function sealConfig(cfg: DesktopConfig, box: SecretBox | null): DesktopConfig {
  const copy = JSON.parse(JSON.stringify(cfg)) as DesktopConfig;
  const from = secretHolders(cfg);
  const to = secretHolders(copy);
  for (let i = 0; i < to.length; i++) {
    const [obj, fields] = to[i];
    const locked = lockedSecrets.get(from[i][0]);
    for (const f of fields) {
      const v = obj[f];
      if (typeof v === 'string' && v !== '') {
        if (box && !v.startsWith(SEALED_PREFIX)) obj[f] = box.seal(v);
      } else if (locked?.[f]) {
        obj[f] = locked[f];
      }
    }
  }
  return copy;
}

export interface OpenResult {
  // Sealed values the keychain could not decrypt; they are dropped, which signs that hub out.
  lost: number;
  // Sealed values kept as they are because there is no keychain to open them with.
  locked: number;
}

// openConfig reads sealed fields back in place. A plaintext field (a config written before sealing, or on a machine
// without a keychain) stays as it is and is sealed by the next save. With a keychain, a sealed field it can no longer
// open (a new keychain, another user account) is dropped. Without one (locked or absent keyring) the field is not
// readable now but may be later, so it is kept aside and written back unchanged by the next save.
export function openConfig(cfg: DesktopConfig, box: SecretBox | null): OpenResult {
  const result: OpenResult = { lost: 0, locked: 0 };
  for (const [obj, fields] of secretHolders(cfg)) {
    for (const f of fields) {
      const v = obj[f];
      if (typeof v !== 'string' || !v.startsWith(SEALED_PREFIX)) continue;
      if (!box) {
        const kept = lockedSecrets.get(obj) ?? {};
        kept[f] = v;
        lockedSecrets.set(obj, kept);
        delete obj[f];
        result.locked++;
        continue;
      }
      try {
        obj[f] = box.open(v);
      } catch {
        delete obj[f];
        result.lost++;
      }
    }
  }
  return result;
}
