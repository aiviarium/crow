// The Esc stack, after Nocturne's lib/layers.ts: what a shell opened (a panel, the side segment, a drawer, a search)
// registers here, and Escape closes only the topmost. Overlays from ui-sdk (dialogs, menus, popovers) handle Escape
// themselves and mark the key as handled, so a layer under an open dialog stays.

import { cell } from './cell.js';
import { keyTaken } from './nav.js';

interface Layer {
  id: symbol;
  close: () => void;
}

const stack: Layer[] = [];
const count = cell(0);
let listening = false;

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || keyTaken(e)) return;
  const top = stack[stack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.close();
}

/**
 * Puts a layer on the Esc stack: Escape calls `close` while it is the topmost and nothing else took the key.
 * Returns the function that takes it off again, which the layer calls when it closes by other means.
 */
export function escLayer(close: () => void): () => void {
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKey);
    listening = true;
  }
  const layer: Layer = { id: Symbol('layer'), close };
  stack.push(layer);
  count.set(stack.length);
  return () => {
    const i = stack.indexOf(layer);
    if (i < 0) return;
    stack.splice(i, 1);
    count.set(stack.length);
  };
}

/** Closes the topmost layer, as Escape would. False when there is none. */
export function closeTopLayer(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** How many layers are open. Tracked. */
export function openLayers(): number {
  return count.get();
}
