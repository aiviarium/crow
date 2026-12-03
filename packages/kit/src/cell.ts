import { useSyncExternalStore } from 'react';

/**
 * A synchronous reactive value with explicit change subscriptions for React 19 (`useSyncExternalStore`).
 * Registries and navigation are also driven from plain code (a module's factory, an event handler), which
 * reads and writes synchronously via `get`, `peek` and `set`.
 */
export interface Cell<T> {
  get(): T;
  /** The value, without subscribing. */
  peek(): T;
  set(v: T): void;
  subscribe(listener: () => void): () => void;
}

export function cell<T>(initial: T, onWrite?: () => void): Cell<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    peek: () => value,
    set(v) {
      if (Object.is(value, v)) return;
      value = v;
      onWrite?.();
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Subscribes a React component to a `Cell<T>`. */
export function useCell<T>(c: Cell<T>): T {
  return useSyncExternalStore(c.subscribe, c.peek, c.peek);
}

/** A lightweight versioned notification hub for stores with multiple cells. */
export class StoreHub {
  private readonly listeners = new Set<() => void>();
  private ver = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  version = (): number => this.ver;

  notify = (): void => {
    this.ver++;
    for (const l of [...this.listeners]) l();
  };
}

/** Subscribes a React component to a `StoreHub`, returning its current version number. */
export function useVersion(hub: { subscribe(listener: () => void): () => void; version(): number }): number {
  return useSyncExternalStore(hub.subscribe, hub.version, hub.version);
}

/** Wraps a cleanup so that calling it again does nothing. */
export function once(fn: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}
