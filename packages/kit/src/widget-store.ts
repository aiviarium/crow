// Keeping a person's layout of a widget area: on the device at once, and on the hub when it keeps it for them
// (`sparrow.hub.prefs`), in a project's space too, where a layout can be shared with everyone in it.

import type { HubPrefs, PrefsAt } from './nav-custom.js';
import type { NavStore } from './nav.js';
import { parseWidgetLayout, widgetLayoutJson, type WidgetPlacement } from './widget-model.js';

/** Where a board keeps a layout: read when it starts, written on each change, followed when the hub's copy comes. */
export interface WidgetLayoutStore {
  read(): WidgetPlacement[] | undefined;
  write(layout: WidgetPlacement[]): void;
  /** Calls back when the layout changed from elsewhere (the hub answered); gives the disposer. */
  subscribe?(listener: () => void): () => void;
  /** The space's shared layout, while the hub keeps one for the area's space. */
  readonly share?: WidgetShare;
}

/** A space's shared layout of an area: everyone in it starts from it until they arrange their own. */
export interface WidgetShare {
  /** The space's name: "Share with Website". */
  label: string;
  /** Makes a layout the space's. */
  set(layout: WidgetPlacement[]): Promise<void>;
  /** Drops the person's own layout for the space's. */
  use(): Promise<void>;
  /** Whether the person's layout is not the space's. */
  differs(): boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Keeps a layout under `key` on the device and under `prefsKey` on the hub through `use(prefs)`: the hub's copy wins,
 * a hub with none takes the device's, and a change made before the hub answered is sent rather than lost. With `space`
 * the person's copy is theirs in that space, and the space's shared one shows through until they have one.
 */
export function keepWidgetLayout(opts: {
  key: string;
  prefsKey: string;
  device?: NavStore;
  space?: { id: string; label: string };
}): WidgetLayoutStore & { use(prefs: HubPrefs | undefined): void; dispose(): void } {
  const mine: PrefsAt | undefined = opts.space ? { space: opts.space.id } : undefined;
  const theirs: PrefsAt | undefined = opts.space ? { space: opts.space.id, shared: true } : undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  let current: WidgetPlacement[] | undefined;
  let shared: WidgetPlacement[] | undefined;
  let changed = false;
  let remote: HubPrefs | undefined;
  let asked = 0;
  try {
    current = parseWidgetLayout(opts.device?.get(opts.key) ?? null);
  } catch {
    current = undefined;
  }
  const saveDevice = () => {
    try {
      if (current) opts.device?.set(opts.key, JSON.stringify(widgetLayoutJson(current)));
    } catch {
      // A full or blocked store keeps it for this page only.
    }
  };
  const share: WidgetShare | undefined = opts.space
    ? {
        label: opts.space.label,
        async set(layout) {
          if (!remote || !theirs) return;
          await remote.set(opts.prefsKey, widgetLayoutJson(layout), theirs);
          shared = layout;
          notify();
        },
        async use() {
          if (!remote || !mine) return;
          await remote.reset?.(opts.prefsKey, mine);
          current = shared;
          changed = false;
          saveDevice();
          notify();
        },
        differs: () => !!shared && !same(widgetLayoutJson(current ?? []), widgetLayoutJson(shared)),
      }
    : undefined;
  return {
    read: () => current,
    write(layout) {
      current = layout;
      changed = true;
      saveDevice();
      void remote?.set(opts.prefsKey, widgetLayoutJson(layout), mine).catch(() => {});
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get share() {
      return share && remote && theirs && remote.has(opts.prefsKey, theirs) ? share : undefined;
    },
    use(prefs) {
      const next = prefs?.has(opts.prefsKey, mine) ? prefs : undefined;
      if (next === remote) return;
      remote = next;
      changed = false;
      const n = ++asked;
      if (!next) return;
      const sharedRead = theirs && next.has(opts.prefsKey, theirs) ? next.get(opts.prefsKey, theirs) : Promise.resolve(undefined);
      Promise.all([next.get(opts.prefsKey, mine), sharedRead]).then(
        ([v, sv]) => {
          if (n !== asked) return;
          shared = parseWidgetLayout(sv);
          const theirsNow = parseWidgetLayout(v);
          if (changed || !theirsNow) {
            // Nothing on the hub yet (or a change came first): it takes this one, unless it would only copy the shared.
            if (current && (changed || !shared)) void next.set(opts.prefsKey, widgetLayoutJson(current), mine).catch(() => {});
            else if (!current && shared) current = shared;
            notify();
            return;
          }
          current = theirsNow;
          saveDevice();
          notify();
        },
        () => {},
      );
    },
    dispose() {
      asked++;
      listeners.clear();
    },
  };
}
