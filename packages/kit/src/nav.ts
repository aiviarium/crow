// Places, views, panels, commands, status items, widgets and navigation (docs/ui.md section 5).

import type { Component } from 'solid-js';
import { cell, once, type Cell } from './cell.js';

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'danger';

export interface MenuItem {
  label: string;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Consecutive items with the same group sit together; a menu draws a line where the group changes. */
  group?: string;
  run: () => void;
}

/** Points at a thing. `label` is for display only; identity is `kind`, `id` and `params`. */
export interface Ref {
  kind: string;
  id: string;
  label?: string;
  params?: Record<string, string>;
}

export interface Segment {
  place: string;
  ref?: Ref;
  view?: string;
  /** The lens the segment is seen through, when its kind has lenses (docs/ui.md 5.9). */
  lens?: string;
}

/** How a place or a view lists its records in the sidebar (docs/ui.md 5.12). */
export interface Entries {
  /** How many show before the rest fold into "Show N more". Default 8. The current one always shows. */
  limit?: number;
}

export interface Location {
  stack: readonly Segment[];
}

export interface PlaceRecord {
  id: string;
  label: string;
  icon?: string;
  tone?: Tone;
  meta?: string;
  ref: Ref;
  menu?: MenuItem[];
}

export interface Place {
  id: string;
  label: string;
  icon?: string;
  group?: string;
  order?: number;
  /** Draws the place's root. A place gives `view` or `views`. */
  view?: Component;
  /**
   * The screens of the place's root, when it has several (People, Groups, Grants): a shell draws them as the root's
   * lenses, one lens each, with the trail, the history and ⌘1 to ⌘9 (docs/ui.md 5.9). The first shown opens first,
   * then the one the person last chose.
   */
  views?: PlaceView[];
  count?: () => number | undefined;
  records?: () => PlaceRecord[];
  /** What can be done at the place itself (add one, roll out), for renderers that draw records without the view. */
  actions?: () => MenuItem[];
  /** Drawn while the place is shown, by any renderer: where the dialogs its actions and records' menus open live. */
  layer?: Component;
  /**
   * A screen of Sparrow's own the place belongs to (docs/ui.md 5.6): a shell shows it as a tab of that screen rather
   * than as an app of its own. `order` below 0 puts it before the screen's own content, which then opens first.
   */
  extends?: HubScreenId;
  /** Where a shell lists the place: with the apps (the default) or with the hub's own screens. */
  section?: 'apps' | 'manage';
  /** What one record is called: "host" reads "Switch host", "Next host". Default "item". */
  noun?: string;
  /** The sidebar lists the place's records under it, so one opens without the place's view. */
  entries?: true | Entries;
  /** Opening one of the place's records enters it as a scope: the sidebar turns to the record's views (5.8). */
  enters?: boolean;
}

/** One screen of a place's root, which a shell draws as a lens of the place (docs/ui.md 5.9). */
export interface PlaceView {
  /** In the module's namespace, unique among the place's views. */
  id: string;
  label: string;
  icon?: string;
  /** One of the hues: sky, teal, mint, amber, ember, rose or orchid. */
  hue?: string;
  /** It is one big thing that takes the whole stage. */
  fill?: boolean;
  /** Tracked; false leaves the view out for now (its facet is missing). */
  when?: () => boolean;
  render: Component;
  /** The things the view lists, which drill in when opened. Default: the place's records. */
  records?: () => PlaceRecord[];
  /** What one of its records is called. Default: the place's noun. */
  noun?: string;
  /** Opening one of its records enters it as a scope. Default: the place's `enters`. */
  enters?: boolean;
}

/** Where `nav.go` opens a place. */
export interface GoOptions {
  /** One of the place's views (Place.views). Default: the one last shown, else the first. */
  view?: string;
}

/** Sparrow's own screens, which a place may extend. */
export type HubScreenId = 'overview' | 'nodes' | 'access' | 'settings';

export interface View {
  id: string;
  /** The ref kind it draws. */
  for: string;
  label: string;
  icon?: string;
  order?: number;
  /** It is one big thing that takes the whole stage (a desktop, a terminal); other views keep a readable column. */
  fill?: boolean;
  render: Component<{ target: Ref }>;
  /** The things the view lists for its target, which drill in when opened: a host's jobs. */
  records?: (target: Ref) => PlaceRecord[];
  /** What one record is called. Default "item". */
  noun?: string;
  /** The sidebar lists the view's records under its row while its target is entered. */
  entries?: true | Entries;
  /** Opening one of its records enters it as a scope of its own. */
  enters?: boolean;
  /** Panels whose content the view already is: a shell does not offer them beside it. */
  covers?: string[];
}

/** A way of looking at a kind of thing: some of its views, under a name and a hue (docs/ui.md 5.9). */
export interface Lens {
  id: string;
  /** The ref kind it is for. */
  for: string;
  label: string;
  icon?: string;
  /** One of the hues: sky, teal, mint, amber, ember, rose or orchid. */
  hue?: string;
  order?: number;
  /** The views it shows, by id, in order. The first opens when the lens is put on. */
  views: string[];
}

/** The person's order of a kind's lenses, and the ones they hid. */
export interface LensPrefs {
  order: string[];
  hidden: string[];
}

/** What a list or table remembers per view (docs/ui.md 3.5): its sort and the widths the person dragged its columns to. */
export interface ListPrefs {
  /** The sort; null is the rows' own order, chosen. */
  sort?: { key: string; dir: 'asc' | 'desc' } | null;
  /** Column widths in pixels, by column key. */
  widths?: Record<string, number>;
}

export interface Panel {
  id: string;
  label: string;
  icon?: string;
  side?: 'right' | 'bottom';
  /** `target` is the ref the panel has drilled to, if any (docs/ui.md 5.13). */
  render: Component<{ target?: Ref }>;
}

export interface Command {
  id: string;
  label: string;
  icon?: string;
  group?: string;
  shortcut?: string;
  run: () => void;
  when?: () => boolean;
}

export interface StatusItem {
  id: string;
  align?: 'start' | 'end';
  order?: number;
  render: Component;
}

export type WidgetForm = 'card' | 'line' | 'chip' | 'tile' | 'row';

export interface Widget {
  id: string;
  label: string;
  icon?: string;
  forms: WidgetForm[];
  render: Component<{ form: WidgetForm }>;
}

export interface OpenOptions {
  view?: string;
  place?: string;
  as?: 'push' | 'replace' | 'side';
}

interface Owned {
  id: string;
  order?: number;
  label?: string;
}

/** A reactive set of contributions with unique ids, listed by order and then label. */
export class Collection<T extends Owned> {
  private readonly items: Cell<readonly T[]> = cell([]);

  constructor(private readonly what: string) {}

  add(item: T): () => void {
    if (this.items.peek().some((x) => x.id === item.id)) throw new Error(`${this.what} "${item.id}" is already registered`);
    const sorted = [...this.items.peek(), item].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.label ?? a.id).localeCompare(b.label ?? b.id),
    );
    this.items.set(sorted);
    return once(() => this.items.set(this.items.peek().filter((x) => x !== item)));
  }

  list(): readonly T[] {
    return this.items.get();
  }

  get(id: string): T | undefined {
    return this.items.get().find((x) => x.id === id);
  }
}

export class Contributions {
  readonly places = new Collection<Place>('place');
  readonly views = new Collection<View>('view');
  readonly panels = new Collection<Panel>('panel');
  readonly commands = new Collection<Command>('command');
  readonly status = new Collection<StatusItem>('status item');
  readonly widgets = new Collection<Widget>('widget');
  readonly lenses = new Collection<Lens>('lens');
}

/** A row of the sidebar, a trail's switcher or a scope's switcher. */
export interface NavRow {
  id: string;
  label: string;
  icon?: string;
  tone?: Tone;
  meta?: string;
  count?: number;
  /** It is what is shown. */
  current: boolean;
  /** What is shown lies under it (a view whose record is open). */
  within?: boolean;
  open: () => void;
  menu?: MenuItem[];
  /** Its records, listed under it. */
  entries?: NavRow[];
  /** How many entries show before the rest fold. */
  limit?: number;
}

export interface NavSection {
  id: string;
  title?: string;
  icon?: string;
  /** The heading opens the place it names. */
  open?: () => void;
  current?: boolean;
  rows: NavRow[];
  /** How many rows show before the rest fold. Unset: all. */
  limit?: number;
}

export interface LensChoice {
  id: string;
  label: string;
  icon?: string;
  hue?: string;
  hidden: boolean;
  current: boolean;
  /** Its ⌘ number, 1 to 9, among the shown lenses. */
  key?: number;
  put: () => void;
}

/** What a shell's sidebar shows: the places, or the scope the person has entered (docs/ui.md 5.12). */
export interface Sidebar {
  /** Changes with the scope: what folded lists and a filter are kept by. */
  key: string;
  title?: string;
  icon?: string;
  /** Out of the scope, to the list it was entered from. */
  up?: { label: string; go: () => void };
  /** The scope's siblings, for a switcher. */
  switcher?: { noun: string; rows: NavRow[] };
  lenses: LensChoice[];
  sections: NavSection[];
}

/** One step of the trail (docs/ui.md 5.11). */
export interface Crumb {
  depth: number;
  label: string;
  icon?: string;
  current: boolean;
  /** Goes to it. Unset on the current one. */
  go?: () => void;
  /** What one sibling is called. */
  noun?: string;
  /** The things beside it, for its switcher. */
  siblings?: () => NavRow[];
  /** The view shown at a place's root, when the place has several (Place.views): "People" then "Groups". */
  view?: string;
}

/** A location in the history, for a back or forward menu. */
export interface Stop {
  index: number;
  label: string;
  /** The view a place's root showed there, when the place has several. */
  view?: string;
  icon?: string;
  go: () => void;
}

/** Where a Nav keeps lens prefs. A shell passes localStorage; tests and the playground pass nothing. */
export interface NavStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const sameRef = (a: Ref | undefined, b: Ref | undefined): boolean =>
  a === b ||
  (!!a && !!b && a.kind === b.kind && a.id === b.id && JSON.stringify(a.params ?? {}) === JSON.stringify(b.params ?? {}));

const sameSeg = (a: Segment, b: Segment): boolean => a.place === b.place && sameRef(a.ref, b.ref);

/** How many leading segments two stacks share, by place and ref (not view). */
function commonPrefix(a: readonly Segment[], b: readonly Segment[]): number {
  let n = 0;
  while (n < a.length && n < b.length && sameSeg(a[n]!, b[n]!)) n++;
  return n;
}

const samePath = (a: readonly Segment[], b: readonly Segment[]): boolean => a.length === b.length && commonPrefix(a, b) === a.length;

/** A place's root as a view, so a shell lists one kind of thing. */
export interface ResolvedView {
  id: string;
  label: string;
  icon?: string;
  fill?: boolean;
  render: Component<{ target?: Ref }>;
}

/** Navigation state, shared by every module and the shell (docs/ui.md 5.3). */
export class Nav {
  private readonly history = cell<{ entries: readonly Location[]; index: number }>({ entries: [], index: -1 });
  private readonly sideSeg = cell<Segment | undefined>(undefined);
  private readonly panelId = cell<string | undefined>(undefined);

  private readonly panelRefs = cell<readonly Ref[]>([]);
  private readonly prefs = cell<Readonly<Record<string, LensPrefs>>>({});
  private readonly lists = cell<Readonly<Record<string, ListPrefs>>>({});
  /** What each lens of a scope last showed: its view and the segments under it, by kind, ref and lens. */
  private readonly lensMemory = new Map<string, { view?: string; tail: readonly Segment[] }>();
  /** The view each place's root last showed, by place (Place.views). */
  private readonly rootViews = cell<Readonly<Record<string, string>>>({});

  constructor(
    private readonly c: Contributions,
    private readonly store?: NavStore,
  ) {}

  location(): Location {
    const h = this.history.get();
    return h.entries[h.index] ?? { stack: [] };
  }

  current(): Segment | undefined {
    const s = this.location().stack;
    return s[s.length - 1];
  }

  /** The segments before the current one. */
  scope(): readonly Segment[] {
    return this.location().stack.slice(0, -1);
  }

  side(): Segment | undefined {
    return this.sideSeg.get();
  }

  panel(): string | undefined {
    return this.panelId.get();
  }

  canBack(): boolean {
    return this.history.get().index > 0;
  }

  canForward(): boolean {
    const h = this.history.get();
    return h.index < h.entries.length - 1;
  }

  /** Starts a new location at a place's root, on `opts.view` when the place has several views. */
  go(place: string, opts: GoOptions = {}): void {
    const views = this.placeViews(place);
    const view = views.find((v) => v.id === opts.view) ?? (views.length ? this.rootViewOf({ place }) : undefined);
    this.move({ stack: [{ place, ...(view ? { view: view.id } : {}) }] });
  }

  /** A place's views that show now (Place.views without those whose `when` is false), in order. */
  placeViews(place: string): PlaceView[] {
    return (this.c.places.get(place)?.views ?? []).filter((v) => v.when?.() !== false);
  }

  /**
   * Opens a ref in a place. By default it goes under the current segment, except that a ref of a kind already on
   * the stack takes that segment's spot (a sibling: another host from a host, or from one of its jobs). `replace`
   * swaps the current segment, `push` always goes under it.
   */
  open(ref: Ref, opts: OpenOptions = {}): void {
    const place = opts.place ?? this.peekCurrent()?.place;
    if (!place) throw new Error('nav.open: no current place; pass opts.place');
    const seg: Segment = { place, ref, ...(opts.view ? { view: opts.view } : {}) };
    if (opts.as === 'side') {
      this.sideSeg.set(seg);
      return;
    }
    const stack = this.peekLocation().stack;
    const samePlace = stack.length > 0 && stack[0]!.place === place;
    const base = samePlace ? stack : [{ place }];
    const top = base[base.length - 1]!;
    if (sameRef(top.ref, ref)) {
      this.move({ stack: [...base.slice(0, -1), opts.view ? seg : { ...seg, ...(top.view ? { view: top.view } : {}) }] });
      return;
    }
    if (opts.as === 'replace' && base.length > 1) {
      this.move({ stack: [...base.slice(0, -1), seg] });
      return;
    }
    if (opts.as !== 'push') {
      for (let i = base.length - 1; i > 0; i--) {
        if (base[i]!.ref?.kind === ref.kind) {
          this.move({ stack: [...base.slice(0, i), seg] });
          return;
        }
      }
    }
    this.move({ stack: [...base, seg] });
  }

  /** Shows another view of the current segment. */
  setView(view: string): void {
    const stack = this.peekLocation().stack;
    const top = stack[stack.length - 1];
    if (!top || top.view === view) return;
    this.replaceTop({ stack: [...stack.slice(0, -1), { ...top, view }] });
  }

  up(): void {
    const stack = this.peekLocation().stack;
    if (stack.length > 1) this.move({ stack: stack.slice(0, -1) });
  }

  /** Goes to a segment of the current stack, dropping the ones after it. */
  upTo(depth: number): void {
    const stack = this.peekLocation().stack;
    if (depth >= 0 && depth < stack.length - 1) this.move({ stack: stack.slice(0, depth + 1) });
  }

  back(): void {
    const h = this.history.peek();
    if (h.index > 0) this.setHistory({ ...h, index: h.index - 1 });
  }

  forward(): void {
    const h = this.history.peek();
    if (h.index < h.entries.length - 1) this.setHistory({ ...h, index: h.index + 1 });
  }

  closeSide(): void {
    this.sideSeg.set(undefined);
  }

  /** Opens a panel, about `target` when given (docs/ui.md 5.13). */
  openPanel(id: string, target?: Ref): void {
    this.panelId.set(id);
    this.panelRefs.set(target ? [target] : []);
  }

  closePanel(): void {
    this.panelId.set(undefined);
    this.panelRefs.set([]);
  }

  /** Moves the open panel on to a linked thing; panelBack returns. Not a history stop. */
  drillPanel(ref: Ref): void {
    if (!this.panelId.peek()) return;
    const refs = this.panelRefs.peek();
    if (sameRef(refs[refs.length - 1], ref)) return;
    this.panelRefs.set([...refs, ref]);
  }

  panelBack(): void {
    const refs = this.panelRefs.peek();
    if (refs.length > 0) this.panelRefs.set(refs.slice(0, -1));
  }

  /** The things the open panel drilled through, the one it shows last. */
  panelTrail(): readonly Ref[] {
    return this.panelRefs.get();
  }

  panelTarget(): Ref | undefined {
    const refs = this.panelRefs.get();
    return refs[refs.length - 1];
  }

  /** The panels a shell offers now: all of them but the ones the shown view covers. */
  panelsFor(): Panel[] {
    const covered = this.viewOf(this.current())?.covers ?? [];
    return this.c.panels.list().filter((p) => !covered.includes(p.id));
  }

  // ---------- history stops (5.10) ----------

  /** Up to `limit` locations behind and ahead of the current one, nearest first. */
  stops(limit = 10): { behind: Stop[]; ahead: Stop[] } {
    const h = this.history.get();
    const at = (k: number): Stop => {
      const stack = h.entries[k]!.stack;
      const i = stack.length - 1;
      const view = this.rootViewLabel(stack, i);
      return { index: k, label: this.labelAt(stack, i), ...(view ? { view } : {}), icon: this.iconAt(stack, i), go: () => this.jump(k) };
    };
    const behind: Stop[] = [];
    for (let k = h.index - 1; k >= 0 && behind.length < limit; k--) behind.push(at(k));
    const ahead: Stop[] = [];
    for (let k = h.index + 1; k < h.entries.length && ahead.length < limit; k++) ahead.push(at(k));
    return { behind, ahead };
  }

  /** Goes to a location in the history by its index. */
  jump(index: number): void {
    const h = this.history.peek();
    if (index >= 0 && index < h.entries.length && index !== h.index) this.setHistory({ ...h, index });
  }

  /** The history as a string, for a shell to keep across reloads. The last 50 locations. */
  save(): string {
    const h = this.history.peek();
    const drop = Math.max(0, h.entries.length - 50);
    return JSON.stringify({ entries: h.entries.slice(drop).map((l) => l.stack), index: Math.max(0, h.index - drop) });
  }

  /** Restores what save gave; false, and nothing changes, for anything else. */
  load(s: string): boolean {
    try {
      const v = JSON.parse(s) as { entries?: unknown; index?: unknown };
      if (!Array.isArray(v.entries) || typeof v.index !== 'number') return false;
      const entries: Location[] = [];
      for (const e of v.entries) {
        const stack = parseStack(e);
        if (!stack || stack.length === 0) return false;
        entries.push({ stack });
      }
      if (entries.length === 0 || v.index < 0 || v.index >= entries.length) return false;
      this.setHistory({ entries, index: Math.floor(v.index) });
      return true;
    } catch {
      return false;
    }
  }

  // ---------- the trail (5.11) ----------

  /** The current location as crumbs: the place, then each thing drilled into. */
  trail(): Crumb[] {
    const stack = this.location().stack;
    return stack.map((_, i) => {
      const last = i === stack.length - 1;
      const from = this.parentOf(stack, i);
      const view = this.rootViewLabel(stack, i);
      return {
        depth: i,
        label: this.labelAt(stack, i),
        ...(view ? { view } : {}),
        icon: this.iconAt(stack, i),
        current: last,
        ...(last ? {} : { go: () => this.upTo(i) }),
        ...(from ? { noun: from.noun } : {}),
        ...(from?.records ? { siblings: () => this.siblingRows(this.peekLocation().stack, i) } : {}),
      };
    });
  }

  // ---------- lenses (5.9) ----------

  /** A kind's lenses in the person's order, hidden ones last. */
  lensesOf(kind: string): Lens[] {
    const all = this.c.lenses.list().filter((l) => l.for === kind);
    const p = this.lensPrefs(kind);
    const rank = (l: Lens) => {
      const i = p.order.indexOf(l.id);
      return i < 0 ? p.order.length + all.indexOf(l) : i;
    };
    const hidden = (l: Lens) => (p.hidden.includes(l.id) ? 1 : 0);
    return [...all].sort((a, b) => hidden(a) - hidden(b) || rank(a) - rank(b));
  }

  /** The lens a segment is seen through: the one holding its view, else the one it names, else the first shown. */
  lensOf(seg: Segment | undefined): Lens | undefined {
    if (!seg?.ref) return undefined;
    const all = this.lensesOf(seg.ref.kind);
    if (all.length === 0) return undefined;
    const named = all.find((l) => l.id === seg.lens);
    if (named && (!seg.view || this.inLens(named, seg.view))) return named;
    if (seg.view) {
      const holding = all.find((l) => l.views.includes(seg.view!));
      if (holding) return holding;
    }
    return named ?? all[0];
  }

  /** The lenses of the thing the person is in, for a lens switch. */
  lenses(): LensChoice[] {
    const stack = this.location().stack;
    const e = this.lensIndex(stack);
    if (e < 0) return [];
    const seg = stack[e]!;
    if (!seg.ref) {
      const cur = this.rootViewOf(seg)?.id;
      return this.placeViews(seg.place).map((v, i) => ({
        id: v.id,
        label: v.label,
        ...(v.icon ? { icon: v.icon } : {}),
        ...(v.hue ? { hue: v.hue } : {}),
        hidden: false,
        current: v.id === cur,
        ...(i < 9 ? { key: i + 1 } : {}),
        put: () => this.setLens(v.id),
      }));
    }
    const cur = this.lensOf(seg);
    const hidden = this.lensPrefs(seg.ref!.kind).hidden;
    let n = 0;
    return this.lensesOf(seg.ref!.kind).map((l) => {
      const isHidden = hidden.includes(l.id);
      const key = !isHidden && n < 9 ? ++n : undefined;
      return {
        id: l.id,
        label: l.label,
        ...(l.icon ? { icon: l.icon } : {}),
        ...(l.hue ? { hue: l.hue } : {}),
        hidden: isHidden,
        current: l.id === cur?.id,
        ...(key ? { key } : {}),
        put: () => this.setLens(l.id),
      };
    });
  }

  /**
   * Puts a lens on the thing the person is in. Each lens remembers the view and the drill it last showed there, and
   * the switch replaces the current location rather than adding one, so back leaves the thing, not the lens.
   */
  setLens(id: string): void {
    const stack = this.peekLocation().stack;
    const e = this.lensIndex(stack);
    if (e < 0) return;
    const seg = stack[e]!;
    if (!seg.ref) {
      // A place's root: its views are its lenses, and each remembers the drill under it.
      const view = this.placeViews(seg.place).find((v) => v.id === id);
      const cur = this.rootViewOf(seg);
      if (!view || view.id === cur?.id) return;
      const key = (v: string) => `\u0000${seg.place}\u0000${v}`;
      if (cur) this.lensMemory.set(key(cur.id), { tail: stack.slice(e + 1) });
      const tail = this.lensMemory.get(key(view.id))?.tail ?? [];
      this.replaceTop({ stack: [{ ...seg, view: view.id }, ...tail] });
      return;
    }
    const ref = seg.ref!;
    const lens = this.lensesOf(ref.kind).find((l) => l.id === id);
    const cur = this.lensOf(seg);
    if (!lens || lens.id === cur?.id) return;
    const key = (l: string) => `${ref.kind}\u0000${JSON.stringify([ref.id, ref.params ?? {}])}\u0000${l}`;
    if (cur) this.lensMemory.set(key(cur.id), { ...(seg.view ? { view: seg.view } : {}), tail: stack.slice(e + 1) });
    const mem = this.lensMemory.get(key(lens.id));
    const view = mem?.view && this.inLens(lens, mem.view) ? mem.view : lens.views[0];
    const next: Segment = { place: seg.place, ref, lens: lens.id, ...(view ? { view } : {}) };
    this.replaceTop({ stack: [...stack.slice(0, e), next, ...(mem?.tail ?? [])] });
  }

  /** ⌘1 to ⌘9: the n-th shown lens. False when there is none, so the key is left alone. */
  putLens(n: number): boolean {
    const l = this.lenses().find((x) => x.key === n);
    if (!l) return false;
    l.put();
    return true;
  }

  lensPrefs(kind: string): LensPrefs {
    const known = this.prefs.get()[kind];
    if (known) return known;
    try {
      const v = JSON.parse(this.store?.get(`sparrow.ui.lenses.${kind}`) ?? 'null') as Partial<LensPrefs> | null;
      const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
      return { order: strs(v?.order), hidden: strs(v?.hidden) };
    } catch {
      return { order: [], hidden: [] };
    }
  }

  setLensPrefs(kind: string, prefs: LensPrefs): void {
    this.prefs.set({ ...this.prefs.peek(), [kind]: prefs });
    try {
      this.store?.set(`sparrow.ui.lenses.${kind}`, JSON.stringify(prefs));
    } catch {
      // A full or blocked store keeps the prefs for this page only.
    }
  }

  /** A list's or table's remembered sort and widths, by the id it was given (`persist`), from the same store. */
  listPrefs(id: string): ListPrefs {
    const known = this.lists.get()[id];
    if (known) return known;
    try {
      const v = JSON.parse(this.store?.get(`sparrow.ui.list.${id}`) ?? 'null') as ListPrefs | null;
      const out: ListPrefs = {};
      const s = v?.sort;
      if (s === null) out.sort = null;
      else if (s && typeof s.key === 'string' && (s.dir === 'asc' || s.dir === 'desc')) out.sort = { key: s.key, dir: s.dir };
      if (v?.widths && typeof v.widths === 'object') {
        const w: Record<string, number> = {};
        for (const [k, n] of Object.entries(v.widths)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) w[k] = n;
        out.widths = w;
      }
      return out;
    } catch {
      return {};
    }
  }

  /** Merges `prefs` into a list's remembered ones and keeps them. */
  setListPrefs(id: string, prefs: ListPrefs): void {
    const next = { ...this.listPrefs(id), ...prefs };
    this.lists.set({ ...this.lists.peek(), [id]: next });
    try {
      this.store?.set(`sparrow.ui.list.${id}`, JSON.stringify(next));
    } catch {
      // A full or blocked store keeps them for this page only.
    }
  }

  // ---------- the sidebar (5.12) ----------

  /** The places, or the scope the person has entered. */
  sidebar(): Sidebar {
    const stack = this.location().stack;
    const e = this.scopeIndex(stack);
    return e < 0 ? this.placesSidebar(stack) : this.scopeSidebar(stack, e);
  }

  /** The index of the deepest segment entered as a scope, or -1. */
  scopeIndex(stack: readonly Segment[] = this.location().stack): number {
    for (let i = stack.length - 1; i >= 1; i--) if (this.parentOf(stack, i)?.enters) return i;
    return -1;
  }

  /** Restores a location, as from a URL, by the same rule as any other move. */
  restore(loc: Location): void {
    if (loc.stack.length > 0) this.move(loc);
  }

  /** The views that can draw a segment, in order: the place's root, or the views for the ref's kind. */
  viewsFor(seg: Segment | undefined): ResolvedView[] {
    if (!seg) return [];
    if (!seg.ref) {
      // A place's views are its lenses, so its root shows one view at a time.
      const v = this.rootViewOf(seg);
      if (v) return [{ id: v.id, label: v.label, icon: v.icon, fill: v.fill, render: v.render as Component<{ target?: Ref }> }];
      const p = this.c.places.get(seg.place);
      if (!p?.view) return [];
      return [{ id: p.id, label: p.label, icon: p.icon, render: p.view as Component<{ target?: Ref }> }];
    }
    return this.kindViews(seg).map((v) => ({ id: v.id, label: v.label, icon: v.icon, fill: v.fill, render: v.render as Component<{ target?: Ref }> }));
  }

  /** The view a segment shows: the one it names, else the first. */
  viewFor(seg: Segment | undefined): ResolvedView | undefined {
    const all = this.viewsFor(seg);
    return all.find((v) => v.id === seg?.view) ?? all[0];
  }

  /** The views of a ref's kind, through its lens when the kind has lenses: the lens's views, then those in no lens. */
  private kindViews(seg: Segment): View[] {
    const all = this.c.views.list().filter((v) => v.for === seg.ref!.kind);
    const lens = this.lensOf(seg);
    if (!lens) return all;
    const lensed = new Set(this.lensesOf(seg.ref!.kind).flatMap((l) => l.views));
    const own = lens.views.map((id) => all.find((v) => v.id === id)).filter((v): v is View => !!v);
    return [...own, ...all.filter((v) => !lensed.has(v.id))];
  }

  /** The registered view a segment with a ref shows. */
  private viewOf(seg: Segment | undefined): View | undefined {
    if (!seg?.ref) return undefined;
    const all = this.kindViews(seg);
    return all.find((v) => v.id === seg.view) ?? all[0];
  }

  /** A view is in a lens when the lens names it, or when no lens of its kind does. */
  private inLens(lens: Lens, view: string): boolean {
    return lens.views.includes(view) || !this.c.lenses.list().some((l) => l.for === lens.for && l.views.includes(view));
  }

  /** The list segment i was opened from: its place's records under the root, else the records of the view above. */
  private parentOf(stack: readonly Segment[], i: number): { records?: PlaceRecord[]; noun: string; enters: boolean } | undefined {
    if (i <= 0 || i >= stack.length) return undefined;
    if (i === 1) {
      const p = this.c.places.get(stack[0]!.place);
      if (!p) return undefined;
      const v = this.rootViewOf(stack[0]!);
      return { records: (v?.records ?? p.records)?.(), noun: v?.noun ?? p.noun ?? 'item', enters: !!(v?.enters ?? p.enters) };
    }
    const above = stack[i - 1]!;
    const v = this.viewOf(above);
    return v && { records: v.records?.(above.ref!), noun: v.noun ?? 'item', enters: !!v.enters };
  }

  private recordAt(stack: readonly Segment[], i: number): PlaceRecord | undefined {
    return this.parentOf(stack, i)?.records?.find((r) => sameRef(r.ref, stack[i]!.ref));
  }

  private labelAt(stack: readonly Segment[], i: number): string {
    const seg = stack[i];
    if (!seg) return '';
    if (!seg.ref) return this.c.places.get(seg.place)?.label ?? seg.place;
    return seg.ref.label ?? this.recordAt(stack, i)?.label ?? seg.ref.id;
  }

  private iconAt(stack: readonly Segment[], i: number): string | undefined {
    const seg = stack[i];
    if (!seg) return undefined;
    if (!seg.ref) return this.c.places.get(seg.place)?.icon;
    return this.recordAt(stack, i)?.icon ?? (i === 1 ? this.c.places.get(seg.place)?.icon : this.viewOf(stack[i - 1])?.icon);
  }

  private siblingRows(stack: readonly Segment[], i: number): NavRow[] {
    const seg = stack[i];
    if (!seg) return [];
    return (this.parentOf(stack, i)?.records ?? []).map((r) =>
      recordRow(r, sameRef(r.ref, seg.ref), false, () => this.move({ stack: [...stack.slice(0, i), siblingSeg(seg, r.ref)] })),
    );
  }

  /**
   * The segment a lens applies to: the scope entered, else the deepest one that has lenses, a thing of a kind with
   * lenses or a place's root with views.
   */
  private lensIndex(stack: readonly Segment[]): number {
    const e = this.scopeIndex(stack);
    if (e >= 0) return e;
    for (let i = stack.length - 1; i >= 0; i--) {
      const s = stack[i]!;
      if (s.ref ? this.c.lenses.list().some((l) => l.for === s.ref!.kind) : this.placeViews(s.place).length > 0) return i;
    }
    return -1;
  }

  /** The view a place's root shows: the one it names, else the one last shown, else the first. */
  private rootViewOf(seg: Segment): PlaceView | undefined {
    const views = this.placeViews(seg.place);
    if (views.length === 0) return undefined;
    const named = views.find((v) => v.id === seg.view);
    if (named) return named;
    let last: string | undefined = this.rootViews.get()[seg.place];
    try {
      last ??= this.store?.get(`sparrow.ui.placeview.${seg.place}`) ?? undefined;
    } catch {
      // A blocked store remembers nothing across reloads.
    }
    return views.find((v) => v.id === last) ?? views[0];
  }

  /** The label of the view a place's root shows, for the trail and the history, when the place has several. */
  private rootViewLabel(stack: readonly Segment[], i: number): string | undefined {
    const seg = stack[i];
    if (!seg || seg.ref || this.placeViews(seg.place).length < 2) return undefined;
    return this.rootViewOf(seg)?.label;
  }

  private placesSidebar(stack: readonly Segment[]): Sidebar {
    const at = stack[0]?.place;
    const groups = new Map<string, NavSection>();
    const sections: NavSection[] = [];
    const tail: NavSection[] = [];
    for (const p of this.c.places.list()) {
      if (p.extends) continue;
      const here = at === p.id;
      if (p.entries) {
        const records = p.records?.() ?? [];
        tail.push({
          id: `place:${p.id}`,
          title: p.label,
          ...(p.icon ? { icon: p.icon } : {}),
          open: () => this.go(p.id),
          current: here && stack.length === 1,
          rows: records.map((r) => {
            const on = here && sameRef(stack[1]?.ref, r.ref);
            return recordRow(r, on && stack.length === 2, on && stack.length > 2, () => this.move({ stack: [{ place: p.id }, { place: p.id, ref: r.ref }] }));
          }),
          limit: (p.entries === true ? undefined : p.entries.limit) ?? 8,
        });
        continue;
      }
      const g = p.section === 'manage' ? '\u0000manage' : (p.group ?? '');
      let s = groups.get(g);
      if (!s) {
        s = { id: g === '\u0000manage' ? 'manage' : g ? `group:${g}` : 'places', ...(g && g !== '\u0000manage' ? { title: g } : {}), rows: [] };
        groups.set(g, s);
        (g === '\u0000manage' ? tail : sections).push(s);
      }
      const count = p.count?.();
      s.rows.push({
        id: p.id,
        label: p.label,
        ...(p.icon ? { icon: p.icon } : {}),
        ...(count ? { count } : {}),
        current: here && stack.length === 1,
        within: here && stack.length > 1,
        open: () => this.go(p.id),
        ...(p.actions ? { menu: this.placeActions(p, here) } : {}),
        ...(here ? this.rootViewEntries(p.id, stack) : {}),
      });
    }
    const manage = tail.findIndex((s) => s.id === 'manage');
    if (manage >= 0) tail.push(...tail.splice(manage, 1));
    return { key: 'places', lenses: [], sections: [...sections, ...tail] };
  }

  /**
   * A place root's views as entries under its row while it is open, when it has several: they are its lenses
   * (section 5.9), and the sidebar is where a shell lists them.
   */
  rootViewEntries(place: string, stack: readonly Segment[] = this.location().stack): { entries?: NavRow[] } {
    const views = this.placeViews(place);
    const root = stack[0];
    if (views.length < 2 || root?.place !== place) return {};
    const cur = this.rootViewOf(root)?.id;
    return {
      entries: views.map((v) => ({
        id: v.id,
        label: v.label,
        ...(v.icon ? { icon: v.icon } : {}),
        current: v.id === cur && stack.length === 1,
        ...(v.id === cur && stack.length > 1 ? { within: true } : {}),
        open: () => (v.id === cur ? this.upTo(0) : this.lensIndex(this.peekLocation().stack) === 0 ? this.setLens(v.id) : this.go(place, { view: v.id })),
      })),
    };
  }

  /**
   * A place's actions as its sidebar row's menu. The dialogs they open live in the place's `layer`, which is drawn
   * only while the place is shown, so an action chosen from elsewhere first goes to the place.
   */
  private placeActions(p: Place, here: boolean): MenuItem[] {
    const list = p.actions?.() ?? [];
    if (here) return list;
    return list.map((a) => ({
      ...a,
      run: () => {
        this.go(p.id);
        setTimeout(() => a.run(), 0);
      },
    }));
  }

  private scopeSidebar(stack: readonly Segment[], e: number): Sidebar {
    const seg = stack[e]!;
    const ref = seg.ref!;
    const from = this.parentOf(stack, e)!;
    const active = this.viewOf(seg)?.id;
    const deeper = stack.length - 1 > e;
    const row = (v: View, lens?: Lens): NavRow => {
      const on = v.id === active;
      const withView: Segment = { place: seg.place, ref, view: v.id, ...(lens ? { lens: lens.id } : seg.lens ? { lens: seg.lens } : {}) };
      const records = v.entries ? (v.records?.(ref) ?? []) : [];
      return {
        id: v.id,
        label: v.label,
        ...(v.icon ? { icon: v.icon } : {}),
        current: on && !deeper,
        within: on && deeper,
        open: () => this.move({ stack: [...stack.slice(0, e), withView] }),
        ...(v.entries
          ? {
              entries: records.map((r) => {
                const hit = on && sameRef(stack[e + 1]?.ref, r.ref);
                return recordRow(r, hit && stack.length === e + 2, hit && stack.length > e + 2, () =>
                  this.move({ stack: [...stack.slice(0, e), withView, { place: seg.place, ref: r.ref }] }),
                );
              }),
              limit: (v.entries === true ? undefined : v.entries.limit) ?? 8,
            }
          : {}),
      };
    };
    // A kind with lenses lists every view, one section per shown lens headed by its name, then the views in no
    // lens: the sidebar groups them, so a shell needs no lens switch beside it (section 5.9).
    const all = this.c.views.list().filter((v) => v.for === ref.kind);
    const lenses = this.lensesOf(ref.kind);
    const cur = this.lensOf(seg);
    const hidden = this.lensPrefs(ref.kind).hidden;
    let sections: NavSection[];
    if (lenses.length === 0) sections = [{ id: 'views', rows: this.kindViews(seg).map((v) => row(v)) }];
    else {
      const lensed = new Set(lenses.flatMap((l) => l.views));
      sections = lenses
        .filter((l) => !hidden.includes(l.id) || l.id === cur?.id)
        .map((l) => ({
          id: `lens:${l.id}`,
          title: l.label,
          ...(l.icon ? { icon: l.icon } : {}),
          current: l.id === cur?.id,
          rows: l.views.map((id) => all.find((v) => v.id === id)).filter((v): v is View => !!v).map((v) => row(v, l)),
        }))
        .filter((x) => x.rows.length > 0);
      const loose = all.filter((v) => !lensed.has(v.id));
      if (loose.length) sections.push({ id: 'views', rows: loose.map((v) => row(v)) });
    }
    const icon = this.iconAt(stack, e);
    return {
      key: stack
        .slice(0, e + 1)
        .map((s) => (s.ref ? `${s.ref.kind}:${s.ref.id}` : s.place))
        .join('/'),
      title: this.labelAt(stack, e),
      ...(icon ? { icon } : {}),
      up: { label: this.labelAt(stack, e - 1), go: () => this.upTo(e - 1) },
      ...(from.records ? { switcher: { noun: from.noun, rows: this.siblingRows(stack, e) } } : {}),
      lenses: this.lenses(),
      sections,
    };
  }

  private peekLocation(): Location {
    const h = this.history.peek();
    return h.entries[h.index] ?? { stack: [] };
  }

  private peekCurrent(): Segment | undefined {
    const s = this.peekLocation().stack;
    return s[s.length - 1];
  }

  /**
   * The history rule. The same path adds nothing (another view of it replaces the entry). A path under the current
   * one, or in another place, is a new entry. A sibling, a parent or any other path in the same place replaces the
   * current entry, after first dropping the entries before it that are not on the new path's own trail, so back
   * leads to where the new path sits in the hierarchy rather than to every sibling seen on the way.
   */
  private move(loc: Location): void {
    const h = this.history.peek();
    const cur = h.entries[h.index]?.stack;
    const next = loc.stack;
    if (!cur || cur.length === 0 || next.length === 0) return this.push(loc);
    const common = commonPrefix(cur, next);
    if (common === cur.length && common === next.length) {
      if (cur[cur.length - 1]!.view !== next[next.length - 1]!.view) this.replaceTop(loc);
      return;
    }
    if (common === 0 || common === cur.length) return this.push(loc);
    let i = h.index;
    while (i > 0) {
      const prev = h.entries[i - 1]!.stack;
      if (prev.length === 0 || prev[0]!.place !== next[0]!.place) break;
      if (commonPrefix(prev, next) === prev.length) break;
      i--;
    }
    const before = h.entries.slice(0, i);
    const last = before[before.length - 1];
    if (last && samePath(last.stack, next)) {
      before[before.length - 1] = loc;
      this.setHistory({ entries: before, index: before.length - 1 });
      return;
    }
    const entries = [...before, loc];
    this.setHistory({ entries, index: entries.length - 1 });
  }

  private push(loc: Location): void {
    const h = this.history.peek();
    // Bounded, so a long session does not keep every location it passed through.
    const entries = [...h.entries.slice(0, h.index + 1), loc].slice(-100);
    this.setHistory({ entries, index: entries.length - 1 });
  }

  private replaceTop(loc: Location): void {
    const h = this.history.peek();
    if (h.index < 0) return this.push(loc);
    const entries = [...h.entries];
    entries[h.index] = loc;
    this.setHistory({ entries, index: h.index });
  }

  /** Every change of location goes through here, which remembers the view a place's root shows. */
  private setHistory(h: { entries: readonly Location[]; index: number }): void {
    this.history.set(h);
    const root = h.entries[h.index]?.stack[0];
    if (!root?.view || root.ref || this.rootViews.peek()[root.place] === root.view) return;
    if (!this.placeViews(root.place).some((v) => v.id === root.view)) return;
    this.rootViews.set({ ...this.rootViews.peek(), [root.place]: root.view });
    try {
      this.store?.set(`sparrow.ui.placeview.${root.place}`, root.view);
    } catch {
      // Kept for this page only.
    }
  }
}

/** A location as a URL-safe string. */
export function encodeLocation(loc: Location): string {
  return encodeURIComponent(JSON.stringify(loc.stack));
}

/** The inverse of encodeLocation; undefined for anything that is not one. */
export function decodeLocation(s: string): Location | undefined {
  try {
    const stack = parseStack(JSON.parse(decodeURIComponent(s)));
    return stack && { stack };
  } catch {
    return undefined;
  }
}

/** A stack read back from JSON, or undefined for anything that is not one. */
function parseStack(v: unknown): Segment[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const str = (x: unknown): x is string => typeof x === 'string';
  const stack: Segment[] = [];
  for (const seg of v) {
    if (!seg || typeof seg !== 'object' || !str(seg.place)) return undefined;
    const out: Segment = { place: seg.place };
    for (const k of ['view', 'lens'] as const) {
      if (seg[k] === undefined) continue;
      if (!str(seg[k])) return undefined;
      out[k] = seg[k];
    }
    if (seg.ref !== undefined) {
      const r = seg.ref;
      if (!r || !str(r.kind) || !str(r.id)) return undefined;
      out.ref = { kind: r.kind, id: r.id };
      if (str(r.label)) out.ref.label = r.label;
      if (r.params && typeof r.params === 'object') {
        const params: Record<string, string> = {};
        for (const [k, x] of Object.entries(r.params)) if (str(x)) params[k] = x;
        out.ref.params = params;
      }
    }
    stack.push(out);
  }
  return stack;
}

/** A sibling's segment in place of `seg`: it keeps the view and lens when it is the same kind of thing. */
function siblingSeg(seg: Segment, ref: Ref): Segment {
  const same = seg.ref?.kind === ref.kind;
  return { place: seg.place, ref, ...(same && seg.view ? { view: seg.view } : {}), ...(same && seg.lens ? { lens: seg.lens } : {}) };
}

function recordRow(r: PlaceRecord, current: boolean, within: boolean, open: () => void): NavRow {
  return {
    id: r.id,
    label: r.label,
    ...(r.icon ? { icon: r.icon } : {}),
    ...(r.tone ? { tone: r.tone } : {}),
    ...(r.meta ? { meta: r.meta } : {}),
    ...(r.menu ? { menu: r.menu } : {}),
    current,
    ...(within ? { within } : {}),
    open,
  };
}

const NOT_TEXT = /^(checkbox|radio|range|color|file|button|submit|reset|image|hidden)$/;

/**
 * Whether a key event's target is a text field, a select or an editable (docs/ui.md 5.14). There a shell takes only
 * the keys a field does not use, and leaves the rest (Ctrl+K, Ctrl+B, Ctrl+1, Ctrl+[ and the like) to the field.
 */
export function typingIn(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !NOT_TEXT.test((el as HTMLInputElement).type);
}

/** The element a key event started on, inside a shadow root too. */
export const keyTarget = (e: Event): EventTarget | null => e.composedPath?.()[0] ?? e.target;

/** Elements that are a layer of their own: keys inside them are theirs. */
const LAYER = '[role="menu"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
/** A layer that holds the keys while it is open, wherever focus is: a modal dialog, a flow, a menu, a sheet. */
const OPEN_LAYER = '[aria-modal="true"], [role="menu"][data-open], [role="dialog"][data-open], [role="alertdialog"][data-open]';

/**
 * Whether a key event is someone else's, so a shell takes no action on it (docs/ui.md 5.14): a handler took it
 * (`defaultPrevented`), it is part of a composition, it started inside a menu or dialog, or a menu, sheet or modal
 * dialog is open. A shell checks this before any key of its own, Escape included.
 */
export function keyTaken(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  const t = keyTarget(e) as Element | null;
  if (t && typeof t.closest === 'function' && t.closest(LAYER)) return true;
  return typeof document !== 'undefined' && document.querySelector(OPEN_LAYER) !== null;
}

/**
 * Binds the history and lens keys (docs/ui.md 5.10, 5.9) on a window or element: ⌘[ and ⌘] (Ctrl elsewhere),
 * Alt+← and Alt+→, the mouse's back and forward buttons, and ⌘1 to ⌘9 for the lenses. It listens in the bubble phase and leaves alone a key that something else took (`keyTaken`: handled, or in
 * or under an open menu or dialog) and any key typed into a text field or editable (docs/ui.md 5.14). Returns the disposer.
 */
export function bindNavKeys(nav: Nav, target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const key = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (keyTaken(e) || typingIn(keyTarget(e))) return;
    const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
    const alt = e.altKey && !e.metaKey && !e.ctrlKey;
    let done = false;
    if (mod && e.key === '[') done = (nav.back(), true);
    else if (mod && e.key === ']') done = (nav.forward(), true);
    else if (alt && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) done = (e.key === 'ArrowLeft' ? nav.back() : nav.forward(), true);
    else if (mod && /^[1-9]$/.test(e.key)) done = nav.putLens(Number(e.key));
    if (done) e.preventDefault();
  };
  const mouse = (ev: Event) => {
    const e = ev as MouseEvent;
    if (e.button !== 3 && e.button !== 4) return;
    e.preventDefault();
    if (e.button === 3) nav.back();
    else nav.forward();
  };
  target.addEventListener('keydown', key);
  target.addEventListener('mouseup', mouse);
  return () => {
    target.removeEventListener('keydown', key);
    target.removeEventListener('mouseup', mouse);
  };
}
