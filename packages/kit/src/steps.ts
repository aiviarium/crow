// The step machine of a flow (sparrow.flow@1): which step it is on, going on once a step's check passes, back,
// the work a step starts with its busy state and error, and what Flow needs to draw the progress line.

import { createMemo, createSignal } from 'solid-js';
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
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A flow's steps. Call it in a component or a root: it makes signals. */
export function createSteps<S extends string>(o: StepsOptions<S>): Steps<S> {
  const first = () => o.steps()[0]!;
  const [cur, setCur] = createSignal<string>(first());
  const step = () => cur() as S;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();
  let running = false;
  const describe = o.describe ?? message;
  // A step that went from the list, after a choice, counts as the last one before it.
  const index = createMemo(() => {
    const l = o.steps();
    const i = l.indexOf(step());
    return i < 0 ? 0 : i;
  });
  const isFinal = () => (o.final ?? []).includes(step());
  const go = (s: S) => {
    setError(undefined);
    setCur(s as string);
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
    setBusy(true);
    setError(undefined);
    try {
      return await work();
    } catch (e) {
      setError(describe(e));
      return undefined;
    } finally {
      running = false;
      setBusy(false);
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
      setError(undefined);
      if (check) {
        let r: boolean | void | Promise<boolean | void>;
        try {
          r = check();
        } catch (e) {
          setError(describe(e));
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
    busy,
    error,
    setError: (e) => setError(e),
    reset: () => {
      running = false;
      setBusy(false);
      go(first());
    },
  };
}
