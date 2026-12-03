// What the shell's tests share to drive React: act for what they do to the page, and setting a field's value the
// way typing does, so React's change tracking sees it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { vi } from 'vitest';

/** Runs `f` inside act, so what it sets off is drawn before it returns, and returns what `f` returned. */
export function run<T>(f: () => T): T {
  let out!: T;
  act(() => {
    out = f();
  });
  return out;
}

/** Lets timers and promises run, and draws what they set off. */
export async function tick(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

/** Sets a field's value as typing would and sends the input event, inside act. */
export function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** vi.waitFor, with what React has to draw drawn inside act before each try. */
export function until<T>(check: () => T, opts?: Parameters<typeof vi.waitFor>[1]): Promise<T> {
  return vi.waitFor(async () => {
    await tick();
    return check();
  }, opts);
}

/** Starts `start` inside act and ticks until its promise settles, so a screen that resolves once drawn can draw. */
export async function settled<T>(start: () => Promise<T>): Promise<T> {
  let done = false;
  let value: T | undefined;
  let error: unknown;
  run(start).then(
    (v) => {
      done = true;
      value = v;
    },
    (e: unknown) => {
      done = true;
      error = e;
    },
  );
  for (let i = 0; i < 500 && !done; i++) await tick();
  if (!done) throw new Error('never settled');
  if (error) throw error;
  return value as T;
}
