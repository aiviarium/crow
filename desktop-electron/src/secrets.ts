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

// sealConfig returns a copy of cfg with every secret field sealed. Without a box it returns cfg itself.
export function sealConfig(cfg: DesktopConfig, box: SecretBox | null): DesktopConfig {
  if (!box) return cfg;
  const copy = JSON.parse(JSON.stringify(cfg)) as DesktopConfig;
  for (const [obj, fields] of secretHolders(copy)) {
    for (const f of fields) {
      const v = obj[f];
      if (typeof v === 'string' && v !== '' && !v.startsWith(SEALED_PREFIX)) obj[f] = box.seal(v);
    }
  }
  return copy;
}

// openConfig reads sealed fields back in place. A plaintext field (a config written before sealing, or on a machine
// without a keychain) stays as it is and is sealed by the next save. A sealed field the keychain can no longer open
// (a new keychain, another user account) is dropped, which signs that hub out; it returns how many it dropped.
export function openConfig(cfg: DesktopConfig, box: SecretBox | null): number {
  let lost = 0;
  for (const [obj, fields] of secretHolders(cfg)) {
    for (const f of fields) {
      const v = obj[f];
      if (typeof v !== 'string' || !v.startsWith(SEALED_PREFIX)) continue;
      try {
        if (!box) throw new Error('no keychain');
        obj[f] = box.open(v);
      } catch {
        delete obj[f];
        lost++;
      }
    }
  }
  return lost;
}
