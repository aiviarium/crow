/// <reference lib="dom" />
// The page's UI root, and the handles modules and the shell use it through.

import { createElement, useSyncExternalStore, type ComponentType } from 'react';
import { StoreHub, cell, once, useCell } from './cell.js';
import { Contributions, Nav, type ForPage, type NavNode, type NavStore, type PageNode, type TreePage, type Command, type Panel, type StatusItem, type Widget } from './nav.js';
import { PartRegistry, type LayerInfo, type Props, type PartImpl, type Rank } from './parts.js';
import type { ConfirmRequest, KitParts, PromptRequest, Toast, ToastOptions } from './types.js';

export interface Modal {
  id: number;
  kind: 'confirm' | 'prompt';
  options: ConfirmRequest | PromptRequest;
  resolve: (v: unknown) => void;
}

/** Queued toasts and the confirm and prompt dialogs waiting to be answered. The outlet draws them. */
export class Overlays {
  private readonly hub = new StoreHub();
  readonly toasts = cell<readonly Toast[]>([], this.hub.notify);
  readonly modals = cell<readonly Modal[]>([], this.hub.notify);
  private next = 1;

  subscribe = this.hub.subscribe;
  version = this.hub.version;

  toast(opts: ToastOptions): number {
    const id = this.next++;
    // The toasts part times it, and dismisses it here when it goes.
    this.toasts.set([...this.toasts.peek(), { ...opts, id }]);
    return id;
  }

  dismiss(id: number): void {
    this.toasts.set(this.toasts.peek().filter((t) => t.id !== id));
  }

  ask<T>(kind: Modal['kind'], options: ConfirmRequest | PromptRequest): Promise<T> {
    return new Promise<T>((resolve) => {
      const id = this.next++;
      const done = (v: unknown) => {
        this.modals.set(this.modals.peek().filter((m) => m.id !== id));
        resolve(v as T);
      };
      this.modals.set([...this.modals.peek(), { id, kind, options, resolve: done }]);
    });
  }
}

/** localStorage, when the page may use it. */
function localStore(): NavStore | undefined {
  try {
    const ls = typeof localStorage === 'undefined' ? undefined : localStorage;
    // A runtime may name a storage it does not provide (Node without a storage file).
    if (!ls || typeof ls.getItem !== 'function') return undefined;
    return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) };
  } catch {
    return undefined;
  }
}

export class UiRoot {
  readonly parts = new PartRegistry();
  readonly contributions = new Contributions();
  readonly nav = new Nav(this.contributions, localStore());
  readonly overlays = new Overlays();
  /** Extra namespaces by module id, granted by the shell. */
  readonly grants = new Map<string, Set<string>>();
  /** Which renderer draws the pages now: pages may lay themselves out for it. */
  readonly renderer = cell<Renderer>('console');
  /** The shell's layouts and the one in use, for Appearance settings to offer. Unset outside a shell with layouts. */
  readonly layout = cell<LayoutChoice | undefined>(undefined);
  /** Where a page's own rail buttons go (ViewRail), while the immersive renderer shows a thing. */
  readonly railEnd = cell<HTMLElement | undefined>(undefined);

  constructor() {
    this.nav.setAsk({
      toast: (o) => void this.overlays.toast(o),
      confirm: (o) => this.overlays.ask<boolean>('confirm', o),
    });
  }
}

/** The built-in renderers: the immersive full-screen one, or the dense console. */
export type Renderer = 'immersive' | 'console';

/** The layouts a shell offers, the one shown and how to pick another. */
export interface LayoutChoice {
  current: string;
  choices: readonly { id: string; label: string; icon?: string }[];
  choose: (id: string) => void;
}

/** The page's root. The client package is loaded once per page (through the import map), so this is shared. */
export const root = new UiRoot();

/** Subscribes to `overlays` (default: `root.overlays`) and returns `{ toasts, modals }`. */
export function useOverlays(overlays: Overlays = root.overlays): { toasts: readonly Toast[]; modals: readonly Modal[] } {
  const toasts = useCell(overlays.toasts);
  const modals = useCell(overlays.modals);
  return { toasts, modals };
}

/** Subscribes to `r.renderer` (default: `root.renderer`) and returns the active `Renderer`. */
export function useRenderer(r: UiRoot = root): Renderer {
  return useCell(r.renderer);
}

/** Subscribes to `r.railEnd` (default: `root.railEnd`) and returns the rail-end container element. */
export function useRailEnd(r: UiRoot = root): HTMLElement | undefined {
  return useCell(r.railEnd);
}

/** Subscribes to `nav` (default: `root.nav`) and returns it. */
export function useNav(nav: Nav = root.nav): Nav {
  useSyncExternalStore(nav.subscribe, nav.version, nav.version);
  return nav;
}

/** Subscribes to `c` (default: `root.contributions`) and returns it. */
export function useContributions(c: Contributions = root.contributions): Contributions {
  useSyncExternalStore(c.subscribe, c.version, c.version);
  return c;
}

export interface HandleOptions {
  /** Shown in overrides(), errors and debugging: a module id, or "shell". */
  owner: string;
  /** Names and ids this handle may define: the facet name. Ignored for the shell. */
  namespace?: string;
  shell?: boolean;
}

/** What a module or the shell draws and registers through . Created by uiFor() or shellUi(). */
export class UiHandle {
  readonly owner: string;
  readonly rank: Exclude<Rank, 'default'>;
  readonly nav: Nav;
  private readonly namespace: string;
  private readonly disposers = new Set<() => void>();
  private disposed = false;

  constructor(
    private readonly r: UiRoot,
    opts: HandleOptions,
  ) {
    this.owner = opts.owner;
    this.rank = opts.shell ? 'shell' : 'module';
    this.namespace = opts.namespace ?? '';
    this.nav = r.nav;
  }

  /** Whether this handle may define or override a name or id. */
  owns(name: string): boolean {
    if (this.rank === 'shell') return true;
    if (this.namespace && (name === this.namespace || name.startsWith(`${this.namespace}.`))) return true;
    for (const p of this.r.grants.get(this.owner) ?? []) if (p === '*' || name.startsWith(p)) return true;
    return false;
  }

  /**
   * A part's component. With a default, adds it as the part's default layer; without, draws
   * whatever is registered under the name, and nothing while nothing is.
   */
  part<N extends keyof KitParts>(name: N): ComponentType<KitParts[N]>;
  part<P extends Props>(name: string, Default?: ComponentType<P>): ComponentType<P>;
  part<P extends Props>(name: string, Default?: ComponentType<P>): ComponentType<P> {
    if (Default) {
      if (name.startsWith('sparrow.')) throw new Error(`${this.owner}: sparrow.* parts are the kit's; override them instead`);
      this.check(name, 'define');
      this.keep(this.r.parts.add<P>(name, 'default', this.owner, (props) => createElement(Default, props)));
    }
    return this.r.parts.component<P>(name);
  }

  /** Replaces a part while this handle lives; returns the undo. */
  override<N extends keyof KitParts>(name: N, impl: PartImpl<KitParts[N]>): () => void;
  override<P extends Props>(name: string, impl: PartImpl<P>): () => void;
  override<P extends Props>(name: string, impl: PartImpl<P>): () => void {
    this.check(name, 'override');
    return this.keep(this.r.parts.add(name, this.rank, this.owner, impl));
  }

  has(name: string): boolean {
    return this.r.parts.has(name);
  }

  overrides(): LayerInfo[] {
    return this.r.parts.list();
  }

  /** Shell only: lets a module define and override names under more prefixes, or "*" for every name. */
  grant(moduleId: string, prefixes: string[]): () => void {
    if (this.rank !== 'shell') throw new Error(`${this.owner}: only the shell grants namespaces`);
    let set = this.r.grants.get(moduleId);
    if (!set) this.r.grants.set(moduleId, (set = new Set()));
    const added = prefixes.filter((p) => !set!.has(p));
    for (const p of added) set.add(p);
    return this.keep(() => {
      for (const p of added) set!.delete(p);
    });
  }

  /**
   * Contributes a navigation node: a page, section, subject, collection or working set. A page `for`
   * a kind is drawn with its thing as `target`; a page of the tree gets none.
   */
  node(n: ForPage): () => void;
  node(n: Exclude<NavNode, PageNode> | TreePage): () => void;
  node(n: NavNode): () => void {
    this.check(n.id, `register a ${n.kind} as`);
    if (n.kind === 'page' && !n.render) throw new Error(`${this.owner}: page "${n.id}" needs a render`);
    if (n.kind === 'collection' && !n.items) throw new Error(`${this.owner}: collection "${n.id}" needs items`);
    if (n.in && n.for) throw new Error(`${this.owner}: node "${n.id}" is either in a node or for a kind, not both`);
    return this.keep(this.r.contributions.nodes.add(n));
  }

  panel(p: Panel): () => void {
    this.check(p.id, 'register a panel as');
    return this.keep(this.r.contributions.panels.add(p));
  }

  command(c: Command): () => void {
    this.check(c.id, 'register a command as');
    return this.keep(this.r.contributions.commands.add(c));
  }

  status(s: StatusItem): () => void {
    this.check(s.id, 'register a status item as');
    return this.keep(this.r.contributions.status.add(s));
  }

  widget(w: Widget): () => void {
    this.check(w.id, 'register a widget as');
    return this.keep(this.r.contributions.widgets.add(w));
  }

  /** What every module registered, for a shell to draw. */
  get registry(): Contributions {
    return this.r.contributions;
  }

  toast(opts: ToastOptions): number {
    return this.r.overlays.toast(opts);
  }

  dismiss(id: number): void {
    this.r.overlays.dismiss(id);
  }

  /** The renderer drawing the places now, read synchronously. React components should use `useRenderer()`. */
  renderer(): Renderer {
    return this.r.renderer.get();
  }

  confirm(opts: ConfirmRequest): Promise<boolean> {
    return this.r.overlays.ask<boolean>('confirm', opts);
  }

  prompt<T = unknown>(opts: PromptRequest): Promise<T | undefined> {
    return this.r.overlays.ask<T | undefined>('prompt', opts);
  }

  /** Removes everything this handle added. Runs on its module's disposal. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const d of [...this.disposers].reverse()) d();
    this.disposers.clear();
  }

  private check(name: string, what: string): void {
    if (this.disposed) throw new Error(`${this.owner}: this UI handle is disposed`);
    if (!this.owns(name)) {
      throw new Error(`${this.owner} may not ${what} "${name}": outside its namespace "${this.namespace}"`);
    }
  }

  private keep(undo: () => void): () => void {
    const d = once(() => {
      this.disposers.delete(d);
      undo();
    });
    this.disposers.add(d);
    return d;
  }
}

