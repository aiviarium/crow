// The step machine of a flow (sparrow.flow@1): which step it is on, going on once a step's check passes, back,
// the work a step starts with its busy state and error, and what Flow needs to draw the progress line.

import { useRef, useSyncExternalStore } from 'react';
import { StoreHub, cell } from './cell.js';
import type { FlowStep } from './types.js';

export interface StepsOptions<S extends string> {
  /** The steps in order. A function, so steps can come and go with what was chosen. */
  steps: () => readonly S[];
  /** A step's label on the progress line. */
  label: (step: S) => string;
  /** Steps that are not left backwards, such as one that follows work under way: no Back, and Close, not Cancel. */
  final?: readonly S[];
  /** The text of an error a check or a run throws; by default its message. */
  describe?: (e: unknown) => string;
}

export interface Steps<S extends string> {
  /** The step it is on. */
  step: () => S;
  is: (step: S) => boolean;
  /** Its place in the steps, from 0. */
  index: () => number;
  /** For Flow's steps, onBack and closeLabel. */
  flowSteps: () => FlowStep[];
  onBack: () => (() => void) | undefined;
  closeLabel: () => string;
  /** Goes to a step. */
  go: (step: S) => void;
  /**
   * Goes to the next step once check passes: false, or a throw (shown as the error), keeps the step. A check that
   * returns a promise makes the step busy while it runs, and a second call meanwhile is ignored; one that does not
   * is decided at once.
   */
  next: (check?: () => boolean | void | Promise<boolean | void>) => Promise<boolean>;
  /** Goes a step back, unless the step is final or the first. */
  back: () => void;
  /** Runs work with busy set, and keeps what it throws as the error; undefined then. */
  run: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  busy: () => boolean;
  error: () => string | undefined;
  setError: (e: string | undefined) => void;
  /** Back to the first step, with no error. */
  reset: () => void;
  subscribe: (listener: () => void) => () => void;
  version: () => number;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A flow's steps state machine. Use `useSteps(...)` in React components to subscribe to changes. */
export function createSteps<S extends string>(o: StepsOptions<S>): Steps<S> {
  const hub = new StoreHub();
  const first = () => o.steps()[0]!;
  const cur = cell<string>(first(), hub.notify);
  const step = () => cur.get() as S;
  const busyCell = cell(false, hub.notify);
  const errorCell = cell<string | undefined>(undefined, hub.notify);
  let running = false;
  const describe = o.describe ?? message;
  // A step that went from the list, after a choice, counts as the last one before it.
  const index = () => {
    const l = o.steps();
    const i = l.indexOf(step());
    return i < 0 ? 0 : i;
  };
  const isFinal = () => (o.final ?? []).includes(step());
  const go = (s: S) => {
    errorCell.set(undefined);
    cur.set(s as string);
  };
  const by = (n: number) => {
    const l = o.steps();
    const at = l.indexOf(step());
    const to = l[Math.max(0, Math.min(l.length - 1, (at < 0 ? 0 : at) + n))];
    if (to !== undefined) go(to);
  };
  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    if (running) return undefined;
    running = true;
    busyCell.set(true);
    errorCell.set(undefined);
    try {
      return await work();
    } catch (e) {
      errorCell.set(describe(e));
      return undefined;
    } finally {
      running = false;
      busyCell.set(false);
    }
  };
  return {
    step,
    is: (s) => step() === s,
    index,
    flowSteps: () => o.steps().map((id) => ({ id, label: o.label(id) })),
    onBack: () => (isFinal() || index() === 0 ? undefined : () => by(-1)),
    closeLabel: () => (isFinal() ? 'Close' : 'Cancel'),
    go,
    next: async (check) => {
      if (running) return false;
      const from = step();
      errorCell.set(undefined);
      if (check) {
        let r: boolean | void | Promise<boolean | void>;
        try {
          r = check();
        } catch (e) {
          errorCell.set(describe(e));
          return false;
        }
        if (r instanceof Promise) {
          // Only a check that waits makes the step busy.
          let ok = false;
          const pending = r;
          await run(async () => {
            ok = (await pending) !== false;
          });
          // A step changed while the check ran (the flow was left, say) stays where it went.
          if (!ok || step() !== from) return false;
        } else if (r === false) return false;
      }
      by(1);
      return true;
    },
    back: () => {
      if (!isFinal()) by(-1);
    },
    run,
    busy: () => busyCell.get(),
    error: () => errorCell.get(),
    setError: (e) => errorCell.set(e),
    reset: () => {
      running = false;
      busyCell.set(false);
      go(first());
    },
    subscribe: hub.subscribe,
    version: hub.version,
  };
}

/** Subscribes a React component to a `Steps` instance, or creates and subscribes to one from `StepsOptions`. */
export function useSteps<S extends string>(input: Steps<S> | StepsOptions<S>): Steps<S> {
  const isInstance = 'subscribe' in input;
  const optsRef = useRef<StepsOptions<S> | undefined>(isInstance ? undefined : input);
  if (!isInstance) optsRef.current = input;
  const createdRef = useRef<Steps<S> | undefined>(undefined);
  if (!isInstance && !createdRef.current) {
    createdRef.current = createSteps<S>({
      steps: () => optsRef.current!.steps(),
      label: (s) => optsRef.current!.label(s),
      final: input.final,
      describe: input.describe ? (e) => optsRef.current!.describe!(e) : undefined,
    });
  }
  const s = isInstance ? input : createdRef.current!;
  useSyncExternalStore(s.subscribe, s.version, s.version);
  return s;
}
