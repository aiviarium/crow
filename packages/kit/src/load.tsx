// Loading data into a view: one store for what a view fetches, and one component that draws it as loading, empty,
// failed with a retry, or the content. Views use these instead of drawing those states themselves.

import { useEffect, useRef, type ReactNode } from 'react';
import { StoreHub, cell, useVersion } from './cell.js';
import { Callout, Empty, IconButton } from './kit.js';

export interface Loaded<T> {
  /** The value when it is there, without waiting: undefined until the first load is in. A failed refresh keeps it. */
  value: () => T | undefined;
  /** Whether the first load is on its way. */
  loading: () => boolean;
  /** Why the first load failed, so there is no value to show. */
  error: () => string | undefined;
  /** Why the last refresh failed while the value from before is still held. */
  refreshError: () => string | undefined;
  /** Loads again; done once the new value or failure is in. */
  reload: () => Promise<void>;
  /** Sets the value without loading, after a change the view made itself. */
  set: (v: T) => void;
  /** Subscribes a React component to state transitions. */
  subscribe: (listener: () => void) => () => void;
  /** Monotonic version for useSyncExternalStore. */
  version: () => number;
}

export interface LoadOptions {
  /** Words for an error, where the integration knows its codes. Default: the error's message. */
  describe?: (e: unknown) => string;
}

/** An error as text. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** What drives a `Loaded` store that is not a plain fetch: a watch, or a store of many. */
export interface LoadedDriver<T> {
  store: Loaded<T>;
  /** Marks a load as begun: the first one shows loading, a later one keeps the value on screen. */
  begin(): void;
  /** A value is in. */
  ok(v: T): void;
  /** A load failed: with a value held it is a refresh error and the value stays, else the first load failed. */
  fail(message: string): void;
}

/**
 * The state of a `Loaded`, for a source that is not one fetch: `load` and the stores that follow a watch share its
 * rules, so a failure never takes a held value away.
 */
export function createLoaded<T>(reload: () => Promise<void>, initial?: T): LoadedDriver<T> {
  const hub = new StoreHub();
  const val = cell<T | undefined>(initial, hub.notify);
  const err = cell<string | undefined>(undefined, hub.notify);
  const stale = cell<string | undefined>(undefined, hub.notify);
  const wait = cell<boolean>(initial === undefined, hub.notify);
  let hasValue = initial !== undefined;
  const ok = (v: T) => {
    hasValue = true;
    err.set(undefined);
    stale.set(undefined);
    val.set(v);
    wait.set(false);
  };
  return {
    store: {
      value: () => val.get(),
      loading: () => wait.get(),
      error: () => err.get(),
      refreshError: () => stale.get(),
      reload,
      set: ok,
      subscribe: hub.subscribe,
      version: hub.version,
    },
    begin() {
      if (!hasValue) wait.set(true);
    },
    ok,
    fail(message) {
      if (hasValue) stale.set(message);
      else err.set(message);
      wait.set(false);
    },
  };
}

/**
 * Starts loading at once. A newer load wins over an older one still on its way. With `initial`, that is the value
 * until the load is in, so a view kept from before draws at once. Once there is a value, a failed refresh keeps it
 * and is reported by `refreshError`, so a blip never takes live UI away.
 */
export function load<T>(fetch: () => Promise<T>, initial?: T, opts: LoadOptions = {}): Loaded<T> {
  const say = opts.describe ?? errorText;
  let seq = 0;
  const reload = async (): Promise<void> => {
    const n = ++seq;
    d.begin();
    try {
      const v = await fetch();
      if (n === seq) d.ok(v);
    } catch (e) {
      if (n === seq) d.fail(say(e));
    }
  };
  const d = createLoaded<T>(reload, initial);
  // A value the view sets itself ends any load still on its way, so the older answer can't undo it.
  const store: Loaded<T> = {
    ...d.store,
    set: (v) => {
      seq++;
      d.ok(v);
    },
  };
  void reload();
  return store;
}

/**
 * Creates and subscribes to a Loaded store in a React component, reloading when `deps` change. `initial` is the value
 * it starts with while the first load is on its way (see `load`).
 */
export function useLoad<T>(fetch: () => Promise<T>, deps: readonly unknown[] = [], initial?: T, opts: LoadOptions = {}): Loaded<T> {
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;
  const storeRef = useRef<Loaded<T> | undefined>(undefined);
  if (!storeRef.current) storeRef.current = load(() => fetchRef.current(), initial, opts);
  const store = storeRef.current;
  useVersion(store);

  const prevDepsRef = useRef<readonly unknown[]>(deps);
  // Runs after every render and compares the caller's deps itself, as useEffect would; fetch is read from a ref.
  useEffect(() => {
    const prev = prevDepsRef.current;
    const changed = prev.length !== deps.length || deps.some((d, i) => !Object.is(d, prev[i]));
    if (changed) {
      prevDepsRef.current = deps;
      void store.reload();
    }
  });

  return store;
}

export interface LoadingProps<T> {
  data: Loaded<T>;
  /** Draws the value. It stays drawn while a refresh runs or fails. */
  children: (v: T) => ReactNode;
  /** What is loading, in a phrase: "the grants". */
  what?: string;
  /** Whether a loaded value has nothing in it. Then `empty` is drawn in place of the content. */
  isEmpty?: (v: T) => boolean;
  /** What to draw for an empty value: an `Empty`'s title, or a node. */
  empty?: ReactNode;
}

export interface LoadStateProps {
  /** The first load is on its way. */
  loading?: boolean;
  /** Why the first load failed, so there is nothing to show. */
  error?: string;
  /** Why a refresh failed while the content is still held: drawn above it as a warning. */
  refreshError?: string;
  /** What is loading, in a phrase: "the grants". */
  what?: string;
  /** Loads again. Without it the failure has no retry. */
  retry?: () => void;
  /** The content, drawn once there is some. */
  children?: ReactNode;
}

/**
 * The one drawing of a load for data that is not a `Loaded` (a store's own flags, a stream): a line while it first
 * loads, the failure with a retry, or the content, with a refresh's failure above it. `Loading` draws through it.
 */
export function LoadState(p: LoadStateProps): ReactNode {
  const what = p.what ? ` ${p.what}` : '';
  const retry = p.retry ? <IconButton icon="refresh" label="Try again" size="sm" onClick={p.retry} /> : undefined;
  if (p.error !== undefined) {
    return (
      <Callout tone="danger" title={`Could not load${what}`} actions={retry}>
        {p.error}
      </Callout>
    );
  }
  if (p.loading) {
    return (
      <div className="sp-muted sp-pad" role="status">
        Loading{what}…
      </div>
    );
  }
  return (
    <>
      {p.refreshError !== undefined ? (
        <Callout tone="warn" title={`Could not refresh${what}`} actions={retry}>
          {p.refreshError}
        </Callout>
      ) : null}
      {p.children}
    </>
  );
}

/**
 * Draws loaded data: a line while it first loads, the failure with a retry, an empty state, or the content. A
 * refresh keeps the content on screen, and one that fails shows a retry above it instead of taking it away.
 */
export function Loading<T>(p: LoadingProps<T>): ReactNode {
  useVersion(p.data);
  const err = p.data.error();
  const loading = p.data.loading();
  const settled = err === undefined && !loading;
  const v = settled ? (p.data.value() as T) : undefined;
  const empty = settled && (p.isEmpty?.(v as T) ?? false);
  return (
    <LoadState what={p.what} error={err} loading={loading} refreshError={p.data.refreshError()} retry={() => void p.data.reload()}>
      {settled ? (empty ? typeof p.empty === 'string' || p.empty === undefined ? <Empty title={p.empty ?? 'Nothing here'} /> : p.empty : p.children(v as T)) : null}
    </LoadState>
  );
}

/** Runs an action and says how it went, for buttons: the error as text, or undefined. */
export async function attempt(f: () => Promise<unknown>, opts: LoadOptions = {}): Promise<string | undefined> {
  try {
    await f();
    return undefined;
  } catch (e) {
    return (opts.describe ?? errorText)(e);
  }
}
