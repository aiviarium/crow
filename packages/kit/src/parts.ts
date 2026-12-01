// Named parts with layered defaults and overrides (docs/ui.md section 2).

import type { Component } from 'solid-js';
import { dynamic, type JSX } from '@solidjs/web';
import { cell, once, type Cell } from './cell.js';

/** Props of any part. */
export type Props = Record<string, any>;

export type Rank = 'default' | 'module' | 'shell';

/** An override: draws the part, with `Next` drawing the layer below it. */
export type PartImpl<P extends Props> = (props: P, Next: Component<P>) => JSX.Element;

export interface LayerInfo {
  name: string;
  rank: Rank;
  owner: string;
}

/** `<namespace>.<local>@<major>`, both in the facet name grammar (docs/ui.md 2.1). */
export const PART_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+@[1-9][0-9]*$/;

const RANK: Record<Rank, number> = { default: 0, module: 1, shell: 2 };

interface Layer extends LayerInfo {
  seq: number;
  impl: PartImpl<any>;
}

interface Slot {
  layers: Cell<readonly Layer[]>;
  /** The component that draws the layer at each depth. */
  at: Component<any>[];
}

const Nothing = (): JSX.Element => undefined;

export class PartRegistry {
  private readonly slots = new Map<string, Slot>();
  private readonly wrapped = new WeakMap<Layer, Map<number, Component<any>>>();
  private seq = 0;

  /** Adds a layer and returns the function that removes it. */
  add<P extends Props>(name: string, rank: Rank, owner: string, impl: PartImpl<P>): () => void {
    if (!PART_NAME.test(name)) throw new Error(`"${name}" is not a part name (namespace.local@major)`);
    const slot = this.slot(name);
    const layer: Layer = { name, rank, owner, seq: ++this.seq, impl };
    slot.layers.set([...peek(slot), layer].sort((a, b) => RANK[b.rank] - RANK[a.rank] || b.seq - a.seq));
    return once(() => slot.layers.set(peek(slot).filter((l) => l !== layer)));
  }

  /** The part's component: draws the top layer, live, and nothing while there is none. */
  component<P extends Props>(name: string): Component<P> {
    if (!PART_NAME.test(name)) throw new Error(`"${name}" is not a part name (namespace.local@major)`);
    return this.depth(name, 0);
  }

  has(name: string): boolean {
    const slot = this.slots.get(name);
    if (!slot) return false;
    return slot.layers.get().length > 0;
  }

  list(): LayerInfo[] {
    const out: LayerInfo[] = [];
    for (const slot of this.slots.values()) for (const l of slot.layers.get()) out.push({ name: l.name, rank: l.rank, owner: l.owner });
    return out;
  }

  private slot(name: string): Slot {
    let s = this.slots.get(name);
    if (!s) {
      s = { layers: cell<readonly Layer[]>([]), at: [] };
      this.slots.set(name, s);
    }
    return s;
  }

  private depth(name: string, d: number): Component<any> {
    const slot = this.slot(name);
    return (slot.at[d] ??= dynamic(() => {
      const layer = slot.layers.get()[d];
      return layer ? this.wrap(layer, d) : Nothing;
    }));
  }

  // One component per layer and depth, so the drawn part keeps its identity until the layer at its depth changes.
  private wrap(layer: Layer, d: number): Component<any> {
    let byDepth = this.wrapped.get(layer);
    if (!byDepth) {
      byDepth = new Map();
      this.wrapped.set(layer, byDepth);
    }
    let c = byDepth.get(d);
    if (!c) {
      const next = this.depth(layer.name, d + 1);
      c = (props: any) => layer.impl(props, next);
      byDepth.set(d, c);
    }
    return c;
  }
}

const peek = (slot: Slot): readonly Layer[] => slot.layers.peek();
