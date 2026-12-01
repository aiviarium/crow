import { createSignal } from 'solid-js';

/**
 * A value that reads current at once and tracks in reactive scopes. Solid 2 shows a signal's write only after the
 * next flush; registries and navigation are also driven from plain code (a module's factory, an event handler),
 * which must see its own write immediately.
 */
export interface Cell<T> {
  get(): T;
  /** The value, without tracking. */
  peek(): T;
  set(v: T): void;
}

export function cell<T>(initial: T): Cell<T> {
  let value = initial;
  const [track, bump] = createSignal(0, { ownedWrite: true });
  return {
    get() {
      track();
      return value;
    },
    peek: () => value,
    set(v) {
      value = v;
      bump((n) => n + 1);
    },
  };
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
