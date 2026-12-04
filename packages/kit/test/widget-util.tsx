// What the widget tests share: mount a part inside an .sp-ui root, as a shell would, press an element, and wait.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

export function mount(view: () => ReactNode): { el: HTMLElement; dispose: () => void } {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const root = createRoot(el);
  const Host = () => view();
  act(() => {
    root.render(<Host />);
  });
  return {
    el,
    dispose: () => {
      act(() => {
        root.unmount();
      });
      el.remove();
    },
  };
}

/** Clicks an element the way a mouse does: pointer and mouse down, pointer and mouse up, click. */
export function press(el: Element | null | undefined): void {
  if (!el) throw new Error('nothing to press');
  act(() => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    (el as HTMLElement).click();
  });
}

/** Waits a macrotask inside act(), for timers and React effects. */
export async function tick(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** Ticks until `check` holds, failing after `ms` milliseconds. */
export async function until(check: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`not true within ${ms} ms`);
    await tick(10);
  }
}
