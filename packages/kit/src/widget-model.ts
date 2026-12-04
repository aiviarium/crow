// The widget model, as data and pure functions: what a widget is (modules contribute them), where widgets go (a view's
// area and its zones), whether one may go somewhere (the placement verdicts the navigation's arrangement uses too),
// and a person's layout of an area.

import type { ComponentType } from 'react';
import type { FieldSpec } from './fields.js';
import type { GridItem } from './widget-grid.js';
import type { MenuItem } from './nav.js';
import { OK, fitsIn, refuse, type Verdict } from './placement.js';

/**
 * The forms a widget takes, from the most room to the least. A widget knows nothing of where it sits: the zone picks
 * the form, out of those the zone allows, and the person may pick another of them.
 *
 * - `card`: a block in a column or a grid cell, with a head and its visual.
 * - `line`: one row: icon, name, a small visual and the figure.
 * - `chip`: a pill in a bar. It opens its card in a popover.
 * - `tile`: a square glyph with its figure, in a narrow strip. It opens its card in a popover.
 * - `row`: a full-width row, while the widget has something to act on (an approval), in a zone that lets it grow.
 */
export type WidgetForm = 'card' | 'line' | 'chip' | 'tile' | 'row';

export const WIDGET_FORM_LABEL: Record<WidgetForm, string> = { card: 'Card', line: 'Line', chip: 'Chip', tile: 'Tile', row: 'Row' };

/** An instance's settings, by key: plain JSON, as its widget's `settings` fields edit them. */
export type WidgetConfig = Record<string, unknown>;

/** What a widget is drawn with: its form, its settings, and what its area gives every widget (its `context`). */
export interface WidgetRenderProps<X = unknown> {
  form: WidgetForm;
  config: WidgetConfig;
  context: X;
}

/** The forms a widget draws when it names none. */
export const DEFAULT_WIDGET_FORMS: readonly WidgetForm[] = ['card', 'line', 'chip', 'tile'];

/** The tag a widget fits, and an area accepts, when neither says: a dashboard. */
export const DASHBOARD = 'dashboard';

/**
 * A kind of widget, contributed as data (`ui.widget(…)`) or handed to a board: what it is called, the forms and sizes it
 * takes, what it fits and needs, its settings, and how it draws. `X` is what its area gives every widget (a project, a
 * conversation).
 */
// biome-ignore lint/suspicious/noExplicitAny: a widget's context is its area's, which a registry can't know
export interface Widget<X = any> {
  id: string;
  label: string;
  icon?: string;
  /** What it is for, in the add picker. */
  description?: string;
  /** Among the widgets a picker offers, lowest first, then by label. */
  order?: number;
  /** The forms it can draw. Default all of them but `row`. */
  forms?: readonly WidgetForm[];
  /** Its size in a grid zone, in cells of 12 columns, and the limits a person may resize it within. Default 4 by 2. */
  size?: { w: number; h: number; minW?: number; minH?: number; maxW?: number; maxH?: number };
  /** Taller heights its card can take in a column, in px, smallest first. Without them it is as tall as its content. */
  heights?: readonly number[];
  /** The kinds of area it goes in (an area `accepts` them). Default `dashboard`. */
  fits?: readonly string[];
  /** What it reads of its area's context (an area `provides` them): a project, a conversation. Default nothing. */
  needs?: readonly string[];
  /** Its settings, drawn with the kit's form. A placement keeps the values as JSON. */
  settings?: readonly FieldSpec[];
  /** Several of it can be placed, each with its own settings. */
  multiple?: boolean;
  /** A control (a picker, a button): its own press target, so a chip of it opens no popover. */
  interactive?: boolean;
  /** Offered only while true: the hub has what it reads. */
  when?: () => boolean;
  /** Whether it has anything to say now. Default true. An area with `hideEmpty` leaves an empty widget out. */
  live?: (context: X, config: WidgetConfig) => boolean;
  /** A state worth a mark on its chip or tile. */
  mark?: (context: X, config: WidgetConfig) => 'warn' | 'danger' | undefined;
  /** Its own entries at the top of its context menu, over the area's (Settings, Move, Remove). */
  menu?: (context: X, config: WidgetConfig) => MenuItem[];
  /** In a zone with `grow`, it takes a full-width `row` while this holds. */
  expands?: (context: X, config: WidgetConfig) => boolean;
  render: ComponentType<WidgetRenderProps<X>>;
}

/** A place in an area that holds widgets: a column, a bar, a grid. */
export interface WidgetZoneDef {
  id: string;
  /** Its name, on its well while editing and in Move to: "Left column". */
  label: string;
  /** The forms its widgets may take. The first is its own, used unless the person picks another. */
  forms: readonly WidgetForm[];
  /** `row` runs its widgets across, `column` down, `grid` on a 12-column grid. Default `column`. */
  layout?: 'row' | 'column' | 'grid';
  /** Its widgets grow to a full-width row while they have something to act on (`Widget.expands`). */
  grow?: boolean;
}

/**
 * Where a view shows widgets the person arranges: a dashboard, the side of a chat. It names what it accepts and what
 * its context gives the widgets, and how its zones lie; a board (`createWidgetBoard`) holds a person's layout of it.
 */
export interface WidgetArea {
  /** Its layout is kept under this, per person: `home`, `acme.project.dashboard`. */
  id: string;
  label: string;
  /** The kinds of widget it takes, by their `fits`. Default `dashboard`. */
  accepts?: readonly string[];
  /** What its context gives the widgets, for their `needs`. */
  provides?: readonly string[];
  zones: readonly WidgetZoneDef[];
}

/** One widget in a layout: which widget, in which zone, in what form and size, with which settings. */
export interface WidgetPlacement extends Partial<Omit<GridItem, 'id'>> {
  /** The instance's key; for a widget placed once, its widget's id. */
  id: string;
  /** The widget; `id` when left out. */
  type?: string;
  zone: string;
  /** The form, out of those its zone allows; left out, the zone's own. */
  form?: WidgetForm;
  cfg?: WidgetConfig;
  /** A card's height in px in a column zone: one of its widget's `heights`. Left out, as tall as its content. */
  height?: number;
  /** A line in a column that opens to its card (a board with `collapsible`). */
  open?: boolean;
}

export const widgetPlacementType = (p: WidgetPlacement): string => p.type ?? p.id;

/** An instance's settings: its own over its widget's defaults. */
export function widgetConfig(widget: Pick<Widget, 'settings'> | undefined, cfg: WidgetConfig | undefined): WidgetConfig {
  const out: WidgetConfig = { ...cfg };
  for (const s of widget?.settings ?? []) if (out[s.key] === undefined && s.default !== undefined) out[s.key] = s.default;
  return out;
}

/** The forms a widget can take in a zone, the zone's own first. Empty when it can't go there. */
export function widgetFormsIn(widget: Pick<Widget, 'forms'> | undefined, zone: Pick<WidgetZoneDef, 'forms'>): WidgetForm[] {
  const can = widget?.forms ?? DEFAULT_WIDGET_FORMS;
  return zone.forms.filter((f) => can.includes(f));
}

/**
 * Whether a widget may go in an area (and in one of its zones), and why not: the area must accept what it fits, give
 * what it needs, and have a zone with a form it draws (in a grid, room for its smallest size).
 */
export function widgetVerdict(widget: Widget, area: WidgetArea, zone?: WidgetZoneDef): Verdict {
  if (!fitsIn(widget.fits ?? [DASHBOARD], area.accepts ?? [DASHBOARD])) return refuse(`${widget.label} isn’t for ${area.label}`);
  const missing = (widget.needs ?? []).find((n) => !(area.provides ?? []).includes(n));
  if (missing) return refuse(`${widget.label} needs a ${missing}`);
  const zones = zone ? [zone] : area.zones;
  const fits = zones.some((z) => widgetFormsIn(widget, z).length > 0 && (z.layout !== 'grid' || (widget.size?.minW ?? 1) <= 12));
  if (!fits) return refuse(zone ? `${widget.label} doesn’t fit in ${zone.label}` : `${widget.label} fits nowhere in ${area.label}`);
  return OK;
}

/**
 * Moves a placement to a zone, before another placement or after the last one `inZone` says is in that zone. Its
 * grid position is dropped when it changes zone, so the grid places it anew.
 */
export function moveWidget(
  layout: readonly WidgetPlacement[],
  id: string,
  zone: string,
  before?: string,
  inZone: (p: WidgetPlacement) => boolean = (p) => p.zone === zone,
): WidgetPlacement[] {
  const was = layout.find((p) => p.id === id);
  const rest = layout.filter((p) => p.id !== id);
  const item: WidgetPlacement = was && was.zone !== zone ? { ...was, zone, x: undefined, y: undefined } : { ...(was ?? { id }), zone };
  let at = before ? rest.findIndex((p) => p.id === before) : -1;
  if (at < 0) {
    const last = rest
      .map((p, i) => [p, i] as const)
      .filter(([p]) => inZone(p))
      .at(-1);
    at = last ? last[1] + 1 : rest.length;
  }
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

/** Swaps a placement with its neighbour among `list` (the zone's widgets in order), by one step either way. */
export function stepWidget(layout: readonly WidgetPlacement[], list: readonly WidgetPlacement[], id: string, by: -1 | 1): WidgetPlacement[] {
  const i = list.findIndex((x) => x.id === id);
  const other = list[i + by];
  if (i < 0 || !other) return [...layout];
  const ids = layout.map((x) => x.id);
  const a = ids.indexOf(id);
  const b = ids.indexOf(other.id);
  const next = [...layout];
  [next[a], next[b]] = [next[b]!, next[a]!];
  return next;
}

/** A key for a new instance: the widget itself the first time, then numbered, for a widget placed more than once. */
export function newWidgetId(layout: readonly WidgetPlacement[], type: string): string {
  if (!layout.some((p) => p.id === type)) return type;
  let n = 2;
  while (layout.some((p) => p.id === `${type}-${n}`)) n++;
  return `${type}-${n}`;
}

const FORMS = new Set<string>(Object.keys(WIDGET_FORM_LABEL));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * A layout read back from storage or a hub (JSON text or the value itself), keeping only well-formed placements: each
 * needs a string `id` and `zone`; unknown forms and non-numeric sizes are dropped, and so is a second placement of one
 * id. Undefined when it isn't a list.
 */
export function parseWidgetLayout(raw: unknown): WidgetPlacement[] | undefined {
  let v = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  const out: WidgetPlacement[] = [];
  for (const r of v) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.zone !== 'string' || seen.has(o.id)) continue;
    seen.add(o.id);
    const p: WidgetPlacement = { id: o.id, zone: o.zone };
    if (typeof o.type === 'string') p.type = o.type;
    if (typeof o.form === 'string' && FORMS.has(o.form)) p.form = o.form as WidgetForm;
    if (o.open === true) p.open = true;
    for (const k of ['x', 'y', 'w', 'h', 'minW', 'minH', 'maxW', 'maxH', 'height'] as const) {
      const n = num(o[k]);
      if (n !== undefined) p[k] = n;
    }
    if (o.cfg && typeof o.cfg === 'object' && !Array.isArray(o.cfg) && Object.keys(o.cfg).length) p.cfg = { ...(o.cfg as WidgetConfig) };
    out.push(p);
  }
  return out;
}

/** A layout as plain JSON, without what is unset, for storage and a hub. */
export function widgetLayoutJson(layout: readonly WidgetPlacement[]): WidgetPlacement[] {
  return layout.map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as unknown as WidgetPlacement);
}
