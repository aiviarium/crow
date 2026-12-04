// A person's arrangement of the navigation: data layered over what modules contribute, keyed by the nodes' ids. A
// module update keeps it, since nothing in it names a position; a node it doesn't know yet finds its place next to
// the neighbour it comes after in the module's order.

import type { NavStore } from './nav.js';

/**
 * How a place opens when picked from the navigation, in a shell with editor groups: `tab` in the tab shown (a preview
 * the next place replaces), `keep` in a tab of its own, `split` in a group of its own beside.
 */
export type OpenMode = 'tab' | 'keep' | 'split';

/**
 * A person's arrangement. Containers are named by key: a root slot (`manage`, `apps`), a subject or section's id,
 * `kind:<kind>` for the pages of every thing of a kind, `root` for the root's sections, `pinned` for the shortcuts,
 * and `<container>#<group>` for a group in a container (`apps#group:Team`, `kind:acme.host#mine:1`).
 */
export interface NavCustom {
  /** By container: its entries' keys in the person's order. Keys it lacks are placed by their neighbours. */
  order?: Record<string, string[]>;
  /** Keys of entries and sections the person removed. They stay reachable through links and the palette. */
  hidden?: string[];
  /** By node id: the container (and group) the person moved it to, within its own level. */
  moved?: Record<string, string>;
  /** The groups the person made, by key (`<container>#mine:<n>`). */
  groups?: Record<string, { label: string }>;
  /** Nodes of the tree with a shortcut at the top of the root, in order. */
  pinned?: string[];
  /** By node id: how the person has it open (see `OpenMode`). */
  opens?: Record<string, OpenMode>;
  /** By collection id: whether the person has it list its items in the navigation or open a page of its own. */
  shows?: Record<string, 'inline' | 'own'>;
}

/** The key a group's entries are kept under: its container's and its own. */
export const groupKey = (container: string, group: string): string => `${container}#${group}`;

/** A container key split into the container and the group in it, if any. */
export function splitKey(key: string): { container: string; group?: string } {
  const i = key.indexOf('#');
  return i < 0 ? { container: key } : { container: key.slice(0, i), group: key.slice(i + 1) };
}

/**
 * The keys in the person's order: the saved ones that still exist, then each key the save lacks right after the key
 * that comes before it in `defaults` (or first when none does), so a new node lands beside its module's neighbours.
 */
export function mergeOrder(defaults: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved?.length) return [...defaults];
  const known = new Set(defaults);
  const out: string[] = [];
  for (const k of saved) if (known.has(k) && !out.includes(k)) out.push(k);
  defaults.forEach((k, i) => {
    if (out.includes(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const p = out.indexOf(defaults[j]!);
      if (p >= 0) {
        at = p + 1;
        break;
      }
    }
    out.splice(at, 0, k);
  });
  return out;
}

/** Items sorted by `mergeOrder` of their keys. */
export function byOrder<T>(items: readonly T[], key: (t: T) => string, saved: readonly string[] | undefined): T[] {
  if (!saved?.length) return [...items];
  const order = mergeOrder(items.map(key), saved);
  const at = new Map(order.map((k, i) => [k, i]));
  return [...items].sort((a, b) => at.get(key(a))! - at.get(key(b))!);
}

/** Moves `key` in `keys` by `delta` places; the list as it was when it can't move. */
export function shiftKey(keys: readonly string[], key: string, delta: number): string[] {
  const i = keys.indexOf(key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= keys.length) return [...keys];
  const out = [...keys];
  out.splice(i, 1);
  out.splice(j, 0, key);
  return out;
}

/** `keys` with `key` put just before or after `target`; as it was when `target` is not there. */
export function placeKey(keys: readonly string[], key: string, target: string, after: boolean): string[] {
  if (key === target) return [...keys];
  const rest = keys.filter((k) => k !== key);
  const t = rest.indexOf(target);
  if (t < 0) return [...keys];
  rest.splice(after ? t + 1 : t, 0, key);
  return rest;
}

const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : undefined);
const record = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const OPENS = new Set<string>(['tab', 'keep', 'split']);
const SHOWS = new Set<string>(['inline', 'own']);

/** An arrangement read back from storage or a hub, with anything that isn't one dropped. */
export function cleanCustom(v: unknown): NavCustom {
  const r = record(v);
  if (!r) return {};
  const out: NavCustom = {};
  const order = record(r.order);
  if (order) {
    const o: Record<string, string[]> = {};
    for (const [k, x] of Object.entries(order)) {
      const list = strings(x);
      if (list?.length) o[k] = list;
    }
    if (Object.keys(o).length) out.order = o;
  }
  const hidden = strings(r.hidden);
  if (hidden?.length) out.hidden = hidden;
  const moved = record(r.moved);
  if (moved) {
    const m: Record<string, string> = {};
    for (const [k, x] of Object.entries(moved)) if (typeof x === 'string') m[k] = x;
    if (Object.keys(m).length) out.moved = m;
  }
  const groups = record(r.groups);
  if (groups) {
    const g: Record<string, { label: string }> = {};
    for (const [k, x] of Object.entries(groups)) {
      const label = record(x)?.label;
      if (typeof label === 'string' && label.trim() && splitKey(k).group?.startsWith('mine:')) g[k] = { label: label.trim() };
    }
    if (Object.keys(g).length) out.groups = g;
  }
  const pinned = strings(r.pinned);
  if (pinned?.length) out.pinned = pinned;
  const choice = <T extends string>(v: unknown, allowed: Set<string>): Record<string, T> | undefined => {
    const m: Record<string, T> = {};
    for (const [k, x] of Object.entries(record(v) ?? {})) if (typeof x === 'string' && allowed.has(x)) m[k] = x as T;
    return Object.keys(m).length ? m : undefined;
  };
  const opens = choice<OpenMode>(r.opens, OPENS);
  if (opens) out.opens = opens;
  const shows = choice<'inline' | 'own'>(r.shows, SHOWS);
  if (shows) out.shows = shows;
  return out;
}

/** Whether an arrangement changes nothing. */
export const isDefaultCustom = (c: NavCustom): boolean => Object.keys(cleanCustom(c)).length === 0;

// ---------- edits ----------

/** Sets a container's order. */
export function withOrder(c: NavCustom, container: string, keys: readonly string[]): NavCustom {
  if (container === 'pinned') return { ...c, pinned: [...keys] };
  return { ...c, order: { ...c.order, [container]: [...keys] } };
}

/** Hides or shows an entry or section by its key. */
export function withHidden(c: NavCustom, key: string, hidden: boolean): NavCustom {
  const rest = (c.hidden ?? []).filter((k) => k !== key);
  return { ...c, hidden: hidden ? [...rest, key] : rest };
}

/** Moves a node to a container (and group) of its level; undefined puts it back where its module has it. */
export function withMoved(c: NavCustom, id: string, to: string | undefined): NavCustom {
  const { [id]: _, ...rest } = c.moved ?? {};
  return { ...c, moved: to === undefined ? rest : { ...rest, [id]: to } };
}

/** Pins or unpins a node; a new pin goes last. */
export function withPinned(c: NavCustom, id: string, on: boolean): NavCustom {
  const rest = (c.pinned ?? []).filter((x) => x !== id);
  return { ...c, pinned: on ? [...rest, id] : rest };
}

/** Adds a group of the person's to a container, and gives its key. */
export function withGroup(c: NavCustom, container: string, label: string): [NavCustom, string] {
  let n = 1;
  while (c.groups?.[groupKey(container, `mine:${n}`)]) n++;
  const key = groupKey(container, `mine:${n}`);
  return [{ ...c, groups: { ...c.groups, [key]: { label: label.trim() } } }, key];
}

export function withGroupLabel(c: NavCustom, key: string, label: string): NavCustom {
  if (!c.groups?.[key] || !label.trim()) return c;
  return { ...c, groups: { ...c.groups, [key]: { label: label.trim() } } };
}

/** Removes a group of the person's: what was moved into it goes back where its module has it. */
export function withoutGroup(c: NavCustom, key: string): NavCustom {
  const { [key]: _, ...groups } = c.groups ?? {};
  const moved = Object.fromEntries(Object.entries(c.moved ?? {}).filter(([, to]) => to !== key));
  const { [key]: _o, ...order } = c.order ?? {};
  return { ...c, groups, moved, order, hidden: (c.hidden ?? []).filter((k) => k !== key) };
}

/** How a node opens; undefined leaves it to the module. */
export function withOpens(c: NavCustom, id: string, mode: OpenMode | undefined): NavCustom {
  const { [id]: _, ...rest } = c.opens ?? {};
  return { ...c, opens: mode ? { ...rest, [id]: mode } : rest };
}

/** Whether a collection lists its items in the navigation or opens a page; undefined leaves it to the module. */
export function withShows(c: NavCustom, id: string, show: 'inline' | 'own' | undefined): NavCustom {
  const { [id]: _, ...rest } = c.shows ?? {};
  return { ...c, shows: show ? { ...rest, [id]: show } : rest };
}

// ---------- keeping it ----------

/**
 * Where a hub keeps a value: the person's own (default), the person's in a space (`space`), or the space's, shared by
 * everyone in it (`space` and `shared`).
 */
export interface PrefsAt {
  space?: string;
  shared?: boolean;
}

/**
 * Settings the hub keeps for the person, offered by a hub's web module as the capability `sparrow.hub.prefs`. Values
 * are plain JSON. `has` says whether the hub keeps a key there at all. `get` gives the value as it resolves there (in a
 * space, the person's own, else the shared one; with `shared`, only the shared one), undefined for none; `reset` takes
 * the value there away, so the next one shows through.
 */
export interface HubPrefs {
  has(key: string, at?: PrefsAt): boolean;
  get(key: string, at?: PrefsAt): Promise<unknown>;
  set(key: string, value: unknown, at?: PrefsAt): Promise<void>;
  reset?(key: string, at?: PrefsAt): Promise<void>;
}

/** The key the navigation's arrangement is kept under, on the hub. */
export const NAV_PREFS_KEY = 'navigation';

/** What `keepCustom` needs of the navigation: its arrangement and a way to follow it. */
export interface CustomHolder {
  custom(): NavCustom;
  setCustom(c: NavCustom): void;
  onCustom(listener: () => void): () => void;
}

/**
 * Keeps the navigation's arrangement: on the device under `key`, read at once, and on the hub through `use(prefs)` when
 * it offers to keep it for the person. The hub's copy wins when there is one; a hub that has none yet takes the
 * device's. A change made before the hub answered is not lost: it is sent instead. Returns the binding.
 */
export function keepCustom(nav: CustomHolder, opts: { store?: NavStore; key: string }): { use(prefs: HubPrefs | undefined): void; dispose(): void } {
  let applying = false;
  let changed = false;
  let remote: HubPrefs | undefined;
  let asked = 0;
  const apply = (c: NavCustom) => {
    applying = true;
    try {
      nav.setCustom(c);
    } finally {
      applying = false;
    }
  };
  const saveDevice = (c: NavCustom) => {
    try {
      opts.store?.set(opts.key, JSON.stringify(c));
    } catch {
      // A full or blocked store keeps it for this page only.
    }
  };
  // What the device kept for this hub, or nothing: another hub's arrangement doesn't carry over.
  let kept: NavCustom = {};
  try {
    const raw = opts.store?.get(opts.key);
    if (raw) kept = cleanCustom(JSON.parse(raw));
  } catch {
    // Something that isn't an arrangement is left out.
  }
  apply(kept);
  const off = nav.onCustom(() => {
    if (applying) return;
    const c = nav.custom();
    changed = true;
    saveDevice(c);
    void remote?.set(NAV_PREFS_KEY, cleanCustom(c)).catch(() => {});
  });
  return {
    use(prefs) {
      const next = prefs?.has(NAV_PREFS_KEY) ? prefs : undefined;
      if (next === remote) return;
      remote = next;
      changed = false;
      const n = ++asked;
      if (!next) return;
      next.get(NAV_PREFS_KEY).then(
        (v) => {
          if (n !== asked) return;
          if (changed || v === undefined || v === null) {
            const mine = cleanCustom(nav.custom());
            if (changed || !isDefaultCustom(mine)) void next.set(NAV_PREFS_KEY, mine).catch(() => {});
            return;
          }
          const c = cleanCustom(v);
          apply(c);
          saveDevice(c);
        },
        () => {},
      );
    },
    dispose() {
      asked++;
      off();
    },
  };
}
