// Props of the sparrow.*@1 parts.

import type { Appearance } from './appearance.js';
import type { HTMLAttributes, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { GridItem } from './widget-grid.js';
import type { WidgetBoardState } from './widget-board.js';
import type { Facet } from '@aiviarium/sparrow';
import type { FieldSpec } from './fields.js';
import type { Item } from './collection.js';
import type { CollectionEntry, CollectionState, Crumb, Level, MenuItem, Nav, PageEntry, SectionEntry, SetEntry, Stop, Tone } from './nav.js';

export type Size = 'sm' | 'md';
export type Variant = 'default' | 'primary' | 'danger' | 'ghost';

export interface IconProps {
  name: string;
  size?: Size;
}

export interface ButtonProps {
  children?: ReactNode;
  icon?: string;
  variant?: Variant;
  size?: Size;
  busy?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
  /** Its tip: what the label doesn't say, such as why it would do what it does. */
  title?: string;
  onClick?: (ev: ReactMouseEvent) => void;
}

export interface IconButtonProps {
  icon: string;
  label: string;
  variant?: Variant;
  size?: Size;
  busy?: boolean;
  disabled?: boolean;
  /** A shortcut such as "mod+r", shown in the tooltip; it does not bind the keys. */
  shortcut?: string;
  onClick?: (ev: ReactMouseEvent) => void;
}

export interface MenuProps {
  /** Destructive items go last, behind a line; a line also goes where `group` changes. */
  items: MenuItem[];
  /** The trigger's accessible name and the menu's. */
  label?: string;
  /** The trigger button's icon. Default "more". */
  icon?: string;
  /**
   * What opens it. "button" (the default) draws a button. "context" draws no button: a right-click, a long press,
   * Shift+F10 or the menu key on `children` opens it, by the pointer.
   */
  trigger?: 'button' | 'context';
  /**
   * With `trigger: "context"`, the item or area the menu belongs to. With a button, what the button shows in place of
   * `icon`, such as an app's mark.
   */
  children?: ReactNode;
  /** Classes for the trigger button, in place of the icon button's. */
  className?: string;
  /** Which edge of the button the menu lines up with. Default "center". */
  align?: 'start' | 'center' | 'end';
}

/** An action of a record or a page, for `Actions`. */
export interface ActionItem extends MenuItem {
  /** Shown as a button. At most two are; without any, the first that is not `danger` is. */
  primary?: boolean;
  /** Shows the button working and keeps it from being pressed again. */
  busy?: boolean;
}

/**
 * Where a control in a head would like to go: a page's action or tool, a collection's search. A preference, not a
 * position: each shell honours it as far as its layout allows.
 */
export interface Placement {
  /** Its place along the line, the row or the menu, lowest first. Default 0; equal ones keep the order given. */
  order?: number;
  /** Who keeps a place on the head's line when it runs short: the highest stays longest. Default 0. */
  priority?: number;
  /** The end it keeps to: `start` follows the title (or starts the row), `end` (default) is with the pane's own buttons. */
  anchor?: 'start' | 'end';
  /**
   * `inline` (default): on the head's line while it fits, else in the "more" menu (an action) or on the row (a tool).
   * `row`: something that wants width (a search field, filters, a switch). A head with a row of its own under the
   * title (immersive) always puts it there; a compact head (the workbench) keeps it on the line while it fits and
   * moves it to a row under its line, rather than into the menu, when it doesn't.
   */
  layout?: 'inline' | 'row';
  /** The width in px it needs to be usable. A head line with less room left moves it to the row. */
  minWidth?: number;
}

export interface ActionsProps {
  /** In order. Danger actions go in the overflow menu, last, behind a line. */
  items: ActionItem[];
  /** Names the overflow menu, as "atelier actions". Default "More actions". */
  label?: string;
  /** How many actions may show as buttons. Default 2. */
  max?: 1 | 2;
  size?: 'sm' | 'md';
}

export interface BadgeProps {
  children: ReactNode;
  tone?: Tone;
}

export interface StateProps {
  tone: Tone;
  children: ReactNode;
}

export interface CalloutProps {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}

export interface EmptyProps {
  title: ReactNode;
  children?: ReactNode;
  icon?: string;
  actions?: ReactNode;
}

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
}

export interface PropsItem {
  label: ReactNode;
  value: ReactNode;
  mono?: boolean;
  /** Text a copy button beside the value puts on the clipboard. */
  copy?: string;
  /** A line under the value. */
  help?: ReactNode;
}

export interface PropsProps {
  items: PropsItem[];
  /** Names the list, for a screen reader. */
  label?: string;
  /** Labels above values, at any width. A phone stacks them either way. */
  stacked?: boolean;
}

/** Why a list or table could not load its rows: drawn in place of them, with a Retry button when `retry` is given. */
export interface ListError {
  title: ReactNode;
  /** One line under the title: what failed, from where. */
  detail?: ReactNode;
  retry?: () => void;
}

export interface RowItem {
  id: string;
  /** The row's title. */
  label: ReactNode;
  /** The meta line under the title. */
  sub?: ReactNode;
  /** The leading mark: an icon, */
  icon?: string;
  /** or a person or thing with a picture or initials, */
  avatar?: { name: string; src?: string };
  /** or anything else (a shell's own mark). */
  lead?: ReactNode;
  /** A dot before the title. */
  tone?: Tone;
  /** The trailing state, before the menu: a State, a Badge, a value. */
  end?: ReactNode;
  onOpen?: () => void;
  menu?: MenuItem[];
  /** A heading drawn before the first row of each run of rows with the same group. */
  group?: string;
  disabled?: boolean;
  /** Drawn faded: stopped, archived. */
  dim?: boolean;
  /** The row's text for typeahead, when `label` is not a string. */
  text?: string;
}

export interface RowsProps {
  items: RowItem[];
  /** Shown while there are no rows (and it is not loading or failed). */
  empty?: ReactNode;
  /** Names the list. */
  label?: string;
  /** Ids of the selected rows; with onSelect, each row gets a checkbox and the selection keys work. */
  selected?: string[];
  onSelect?: (ids: string[]) => void;
  /** Skeleton rows in place of the rows while they load. */
  loading?: boolean;
  /** The rows failed to load: shown in their place. */
  error?: ListError;
  /** Draw only the rows in view. On by itself past 100 rows; false keeps every row drawn. */
  virtual?: boolean;
  /** A scrolling box of its own this tall; without it a long list scrolls with the page. */
  height?: string;
  /** No box around the rows and no lines between them, for rows that sit on a page or in a shell's column. */
  plain?: boolean;
}

export interface ListRowProps extends RowItem {
  /** Draws a checkbox before the row. */
  selectable?: boolean;
  selected?: boolean;
  onSelectChange?: (on: boolean) => void;
  /** Set by the list that draws the row: its place from 1 among `setsize` rows (a virtual list draws only some). */
  pos?: number;
  setsize?: number;
  /** Set by the list: 0 on the row Tab lands on, -1 on the others. A row alone is a tab stop when it opens. */
  tabIndex?: 0 | -1;
  /** Set by the list: a click on the row, which returns true when the list took it as a selection gesture. */
  onPress?: (e: ReactMouseEvent) => boolean;
}

export interface Column<R> {
  key: string;
  title: string;
  spec?: FieldSpec;
  value?: (row: R) => unknown;
  render?: (row: R) => ReactNode;
  /**
   * Whether a press on the title sorts by it. Default: true when the column says what it sorts by (`compare`,
   * `sortValue`, `value` or `spec`) or shows its plain value (no `render`), unless the table has `sortable: false`.
   */
  sortable?: boolean;
  /** What it sorts by when that differs from what it shows: a timestamp behind "5 min ago". */
  sortValue?: (row: R) => unknown;
  /** Orders two rows for this column, ascending; wins over `sortValue`. */
  compare?: (a: R, b: R) => number;
  align?: 'start' | 'end';
  /** The starting width: "120px", "20%". A width the person dragged it to wins. */
  width?: string;
  /** Whether its edge can be dragged. Default true in a table that resizes. */
  resizable?: boolean;
  /** The narrowest it can be dragged to, in pixels. Default 48. */
  minWidth?: number;
  /**
   * Where the list layout (a phone, a narrow box) shows it. Default: the first column is the title, an end-aligned last column
   * the end, the rest meta.
   */
  list?: 'title' | 'meta' | 'end' | 'lead' | 'hide';
}

export interface Sort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface TableProps<R = any> {
  rows: readonly R[];
  rowKey?: (row: R) => string;
  columns: Column<R>[];
  /** Runs on a click on a row or Enter on it. */
  onOpen?: (row: R) => void;
  menu?: (row: R) => MenuItem[];
  selected?: string[];
  onSelect?: (keys: string[]) => void;
  /** The key of the row that is open elsewhere, such as beside the table: it takes the selection fill. */
  current?: string;
  /** The sort, controlled. Without it the table keeps its own (saved with `persist`). */
  sort?: Sort;
  /**
   * The person chose a sort; a third press on a column clears it, which passes undefined. With onSort the caller
   * sorts the rows (on the server, say) and the table draws them as given.
   */
  onSort?: (sort: Sort | undefined) => void;
  /** Whether column titles sort. Default true; a column's own `sortable` wins. */
  sortable?: boolean;
  /** Remembers the sort and column widths across reloads under this id, one per view, such as "rookery.machines". */
  persist?: string;
  /** Whether column edges can be dragged to resize them (desktop, with the head shown). Default true. */
  resizable?: boolean;
  /** Rows can be dragged (or moved with the arrow keys on their handle) into a new order, while no sort is active. */
  onReorder?: (keys: string[]) => void;
  /** Shown while there are no rows (and it is not loading or failed). */
  empty?: ReactNode;
  /** Skeleton rows in place of the rows while they load. */
  loading?: boolean;
  /** The rows failed to load: shown in their place. */
  error?: ListError;
  /** Names the table. With search, tools or a note it also gets a head of its own. */
  label?: string;
  /** A search box in the table's head. The caller filters the rows. */
  search?: { value: string; onChange: (value: string) => void; placeholder?: string };
  /** Filters and pickers at the end of the head: a FilterBar's chips, a select. */
  tools?: ReactNode;
  /** A line under the head, such as what the filters mean. */
  note?: ReactNode;
  /** A heading row before each run of rows with the same group, in the rows' order. */
  group?: (row: R) => string;
  /** Rows drawn faded: stopped, archived. */
  dim?: (row: R) => boolean;
  /** Leave out the row of column titles, for a table of one column. */
  head?: boolean;
  /** Draw only the rows in view. On by itself past 100 rows; false keeps every row drawn. */
  virtual?: boolean;
  /**
   * A scrolling box of its own this tall, with the head held at its top; without it a long table scrolls with the
   * page, its head with it.
   */
  height?: string;
  /**
   * How a phone, or a box too narrow for the columns (a side bar, a panel, a narrow editor group; under
   * `COLUMN_ROOM` pixels a column), shows it: as a list (default), in the kit's list layout, or as the table.
   */
  phone?: 'list' | 'table';
}

export interface ValueProps {
  spec: FieldSpec;
  value: unknown;
}

export interface FieldProps {
  label: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  for?: string;
  /** The control sits before its label, on one row, as for a switch. */
  inline?: boolean;
  children: ReactNode;
}

export interface ControlProps<V = any> {
  id: string;
  spec: FieldSpec;
  value: V;
  onChange: (value: V) => void;
  invalid?: boolean;
}

export interface FormProps {
  fields: FieldSpec[];
  /** The value to start from; a field without one starts at its default. */
  value?: Record<string, unknown>;
  /** Without it the form has no button of its own: a page that saves more than one form saves it. */
  onSubmit?: (value: Record<string, unknown>) => void | Promise<void>;
  submit?: string;
  problems?: Record<string, string>;
  onChange?: (value: Record<string, unknown>) => void;
  /** More buttons beside the submit one. */
  actions?: ReactNode;
  /** Shown when there are no fields. Default "It takes nothing." */
  empty?: ReactNode;
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** `xl` is a window of its own (Settings): a fixed height, and a body without padding that its content lays out. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: ReactNode;
  children?: ReactNode;
}

export interface FlowStep {
  id: string;
  label: string;
}

/** A full-window flow of steps, such as making something: its own screen until it is done or left. */
export interface FlowProps {
  open: boolean;
  /** Leaves the flow: the close button and Esc. */
  onClose: () => void;
  /** The flow's name, in its bar. */
  title: ReactNode;
  /** The steps, for the progress line; `step` is the current one's id. */
  steps?: FlowStep[];
  step?: string;
  /** This step's heading and text, above its content. */
  heading?: ReactNode;
  description?: ReactNode;
  /** Goes a step back; without it there is no Back button. */
  onBack?: () => void;
  /** The name of the close button, an X: default Cancel (Close once the work is done, say). */
  closeLabel?: string;
  /** The person has to finish: there is no close button and Esc does nothing. */
  required?: boolean;
  /** The step's buttons, under it. */
  footer?: ReactNode;
  /**
   * How wide the step's column is: sm 400px, md 640px (default), lg 880px. full fills the window below the bar, for
   * a flow whose content is a surface of its own, such as a remote desktop or a map.
   */
  size?: 'sm' | 'md' | 'lg' | 'full';
  children?: ReactNode;
}

export interface ConfirmRequest {
  title: string;
  body?: string;
  confirm?: string;
  danger?: boolean;
}

export interface ConfirmProps extends ConfirmRequest {
  onResult: (ok: boolean) => void;
}

export interface PromptRequest {
  title: string;
  body?: string;
  field: FieldSpec;
  value?: unknown;
  confirm?: string;
}

export interface PromptProps extends PromptRequest {
  onResult: (value: unknown) => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: Tone;
  /** Milliseconds; 0 keeps it until dismissed. Default 5000, and at least 8000 with an action. */
  duration?: number;
  action?: { label: string; run: () => void };
}

export interface Toast extends ToastOptions {
  id: number;
}

export interface ToastsProps {
  items: readonly Toast[];
  dismiss: (id: number) => void;
}

// ---------- primitives (kit/primitives.tsx) ----------

/** A colour that tells things apart and means nothing: the --sp-hue-* tokens. */
export type Hue = 'sky' | 'teal' | 'mint' | 'amber' | 'ember' | 'rose' | 'orchid';

export interface TooltipProps {
  /**
   * The hint: plain text, since a tooltip can't be focused. A function is read when it opens; one that gives nothing
   * keeps it shut.
   */
  content: ReactNode | (() => ReactNode);
  /** The trigger, drawn with the props it needs spread onto its element. */
  children: (trigger: Record<string, unknown>) => ReactNode;
  /** A shortcut such as "mod+k", shown after the hint and set as the trigger's aria-keyshortcuts. */
  shortcut?: string;
  /** Where it opens: below by default; a vertical bar's tips open beside it. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** "label" when the hint is the trigger's name (an icon button), else it describes the trigger. */
  type?: 'label' | 'description';
}

export interface InfoTipProps {
  /** What the tip says. */
  children: ReactNode;
  /** The button's name. Default "More information". */
  label?: string;
}

export interface AvatarProps {
  /** Whose it is: the initials and the accessible name. */
  name: string;
  /** A picture; the initials show until it loads, and if it fails. */
  src?: string;
  /** 16, 20, 28 (default) or 36px. */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** A circle for a person (default), a rounded square for anything else: an agent, a service. */
  kind?: 'person' | 'thing';
  /** The colour of the initials; by default one picked from the name. */
  hue?: Hue;
  /** Leaves the avatar out of the accessibility tree, when a name next to it says who it is. */
  decorative?: boolean;
}

export interface AvatarStackProps {
  people: { name: string; src?: string }[];
  /** How many to show before a +N. Default 4. */
  max?: number;
  size?: 'xs' | 'sm' | 'md';
}

export interface IdenticonProps {
  /** What the image is drawn from: the same seed always draws the same image. */
  seed: string;
  /** 16px (default) or 24px. */
  size?: 'sm' | 'md';
  /** Names the image; without it the image is decorative. */
  label?: string;
}

export interface CountProps {
  value: number;
  /** Above this it shows max+. Default 99. */
  max?: number;
  tone?: Tone;
}

export interface ChipProps {
  children: ReactNode;
  icon?: string;
  hue?: Hue;
  /** Draws a remove button; the chip's text names it ("Remove ci"). */
  onRemove?: () => void;
  disabled?: boolean;
}

export interface StatusDotProps {
  tone: Tone;
  /** Names the dot when no text next to it says the status. */
  label?: string;
  /** A soft pulse, for something live or under way. */
  pulse?: boolean;
}

export interface KbdProps {
  /** A shortcut such as "mod+k" or "shift+?", drawn for this platform (⌘K on a Mac, Ctrl+K elsewhere). */
  keys?: string;
  /** Text drawn as it is, instead of `keys`. */
  children?: ReactNode;
}

export interface TruncateProps {
  text: string;
  /** Keep the end too: "sha256:3f9a…c1d2" for ids and paths. */
  middle?: boolean;
  /** Lines before the ellipsis, for text that wraps. Default 1. */
  lines?: number;
  mono?: boolean;
}

export interface SkeletonProps {
  /** A line of text (default), a block, or a circle. */
  shape?: 'text' | 'block' | 'circle';
  /** Lines of text to draw. Default 1. */
  lines?: number;
  /** A CSS length, for a block or a circle. */
  width?: string;
  height?: string;
}

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  /** What is under way, read out. Default "Loading". */
  label?: string;
}

export interface ProgressProps {
  /** How far; null while it is under way but how far is unknown. */
  value: number | null;
  max?: number;
  label?: ReactNode;
  /** Shows the value as a percentage next to the label. */
  showValue?: boolean;
  tone?: Tone;
}

/** One of a control's choices. */
export interface Choice {
  value: string;
  /** Shown in place of the value. */
  label?: string;
  icon?: string;
  /** A line under the label, in a radio group or a select's list. */
  help?: string;
  disabled?: boolean;
}

/** What every text-like control takes. `label` names it when no visible label does (a Field's label does). */
interface TextControl<V> {
  id?: string;
  value: V;
  onChange: (value: V) => void;
  label?: string;
  placeholder?: string;
  invalid?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
}

export interface TextFieldProps extends TextControl<string> {
  type?: 'text' | 'email' | 'url' | 'tel';
  mono?: boolean;
  maxLength?: number;
  /** An icon before the text. */
  icon?: string;
  /** Text after the value, such as a unit. */
  suffix?: string;
  /** A button that empties it, shown while it has text. */
  clearable?: boolean;
  autoComplete?: string;
}

export interface SearchFieldProps extends Omit<TextControl<string>, 'invalid' | 'readOnly'> {
  /** A shortcut hint shown at the end while it is empty, such as "mod+k". */
  shortcut?: string;
  onSubmit?: (value: string) => void;
}

export interface TextAreaProps extends TextControl<string> {
  rows?: number;
  /** Grows with its text, up to a limit. */
  autoResize?: boolean;
  mono?: boolean;
  maxLength?: number;
  /** Called on mod+Enter. */
  onSubmit?: (value: string) => void;
}

export interface NumberFieldProps extends TextControl<number | undefined> {
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Minus and plus buttons on either side. */
  stepper?: boolean;
}

export interface PasswordInputProps extends TextControl<string> {
  /** Setting a new password rather than signing in, for password managers. */
  newPassword?: boolean;
}

export interface SwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Text after the switch; the same in both states. Without it, a Field's label or aria names it. */
  label?: ReactNode;
  disabled?: boolean;
  readOnly?: boolean;
}

export interface CheckboxProps {
  id?: string;
  checked: boolean | 'mixed';
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  /** Names it when there is no visible label, as in a table's select column. */
  ariaLabel?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  id?: string;
  value: string | undefined;
  options: Choice[];
  onChange: (value: string) => void;
  /** Names the group when no visible label does. */
  label?: string;
  /** The id of the element that names the group, such as a Field's label. */
  labelledBy?: string;
  orientation?: 'vertical' | 'horizontal';
  disabled?: boolean;
  readOnly?: boolean;
}

export interface SegmentedProps {
  id?: string;
  value: string | undefined;
  options: Choice[];
  onChange: (value: string) => void;
  label?: string;
  labelledBy?: string;
  size?: 'sm' | 'md';
  /** Fills its row, items sharing the width. */
  fill?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

export interface SliderProps {
  id?: string;
  value: number | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
  labelledBy?: string;
  unit?: string;
  /** Shows the value at the end. Default true. */
  showValue?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

export interface SelectProps extends TextControl<string> {
  options: Choice[];
  /** The id of the element that names it, such as a Field's label. */
  labelledBy?: string;
  /** A first choice that sets it back to nothing, named this. */
  noneLabel?: string;
}

export interface ColorFieldProps extends TextControl<string> {
  /** Colours offered under the picker, as hex codes. */
  presets?: string[];
}

export interface ComboboxProps extends TextControl<string> {
  options: Choice[];
  /** Text that matches no choice can be the value. */
  allowCustom?: boolean;
  /** Shown when nothing matches. Default "No matches". */
  empty?: string;
}

export interface TagInputProps extends TextControl<string[]> {
  /** Tags offered as you type. Without any, it takes any text. */
  suggestions?: string[];
  /** New tags can be made from the text typed. Default true. */
  create?: boolean;
  max?: number;
}

export interface DatePickerProps extends TextControl<string | null> {
  /** The earliest and latest day, as "2026-10-16". */
  min?: string;
  max?: string;
}

export interface TimeInputProps extends TextControl<string | null> {
  seconds?: boolean;
  /** The id of the element that names it, such as a Field's label: it is a group of parts, not one input. */
  labelledBy?: string;
}

export interface InlineFieldProps {
  value: string;
  /** Called on Enter or leaving the field, when the text changed. Escape puts the saved value back. */
  onCommit: (value: string) => void;
  /** What is edited ("Title"): its accessible name. */
  label: string;
  placeholder?: string;
  variant?: 'title' | 'text' | 'mono';
  readOnly?: boolean;
}

// ---------- overlays (kit/overlays.tsx) ----------

export interface PopoverProps {
  /** Draws the trigger with these props spread on it, as a tooltip's does. */
  trigger: (props: Record<string, unknown>) => ReactNode;
  children: ReactNode;
  /** Names the popover, at its top. */
  title?: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface HoverCardProps {
  /** Draws the trigger (usually a link) with these props spread on it. */
  trigger: (props: Record<string, unknown>) => ReactNode;
  /** A preview: nothing in it can be reached only from here. */
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Milliseconds before it opens. Default 500. */
  delay?: number;
}

export interface ContextMenuProps {
  items: MenuItem[];
  /** The area a right-click, a long press, Shift+F10 or the menu key opens it on. */
  children: ReactNode;
  /** Names the menu. Default "Actions". */
  label?: string;
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** The edge it comes from. Default bottom. */
  side?: 'bottom' | 'start' | 'end';
  /** Where it can rest: fractions of the screen, pixels, or "content". The first is where it opens. */
  snapPoints?: (number | `${number}px` | `${number}rem` | `${number}%` | 'content')[];
  children?: ReactNode;
  footer?: ReactNode;
}

// ---------- data (kit/data.tsx) ----------

export interface FilterDef {
  key: string;
  label: string;
  options: Choice[];
  /** One choice at a time. Default: any number. */
  single?: boolean;
}

export interface FilterBarProps {
  filters: FilterDef[];
  /** The chosen values, by filter key. A filter with none chosen is off. */
  value: Record<string, string[]>;
  onChange: (value: Record<string, string[]>) => void;
  /** A search box first in the bar. */
  search?: { value: string; onChange: (value: string) => void; placeholder?: string };
  /** At the end of the bar: a sort or a view switch. */
  end?: ReactNode;
  /** All the filters behind one Filters button, its popover a section per filter: for a narrow place (a pane's head). */
  compact?: boolean;
}

export interface SelectionBarProps {
  /** How many are selected; the bar shows while it is more than 0. */
  count: number;
  /** What can be done to them. Destructive ones last. */
  actions: MenuItem[];
  onClear: () => void;
  /** What a selected thing is called, for "3 machines selected". Default "selected". */
  noun?: (count: number) => string;
}

export interface TreeNode {
  id: string;
  label: string;
  icon?: string;
  /** Text at the end of the row: a count, a size. */
  meta?: string;
  tone?: Tone;
  /** Its children; an empty array is a branch whose children load with onLoad. */
  children?: TreeNode[];
  disabled?: boolean;
}

export interface TreeProps {
  items: TreeNode[];
  /** Names the tree. */
  label: string;
  /** The selected node's id. */
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  /** Runs on Enter or a press on a node, apart from selecting it: open a file. */
  onOpen?: (id: string) => void;
  expanded?: string[];
  onExpandedChange?: (ids: string[]) => void;
  /** The node for the current page: it is marked, and its parents open. */
  current?: string;
  /** Loads a branch's children the first time it opens. */
  onLoad?: (id: string) => Promise<unknown>;
  /** Actions for a node, on right-click, a long press or Shift+F10. */
  menu?: (node: TreeNode) => MenuItem[];
  /** Draw only the nodes in view. On by itself past 100 open nodes; false keeps every node drawn. */
  virtual?: boolean;
  /** A scrolling box of its own this tall; without it a long tree scrolls with the page. */
  height?: string;
  /**
   * While on, nodes move with `onMove`: dragged (with a finger, by their grip) or with Alt and the arrows. The tree is
   * marked as arranged, and a drag marks where the node would go.
   */
  arranging?: boolean;
  /** Moves a node where it was dropped. The tree draws the new order once `items` has it. */
  onMove?: (id: string, to: TreeDrop) => void;
  /** Whether a node may go there: false, or why not, refuses it. A node never goes into itself. */
  canMove?: (id: string, to: TreeDrop) => boolean | string;
}

/** Where a node moved in a tree goes: under `parent` (null at the top), between its new neighbours `after` and `before`. */
export interface TreeDrop {
  parent: string | null;
  after?: string;
  before?: string;
}

// ---------- board (kit/board.tsx) ----------

/** A card on a board: what one item shows there. */
export interface BoardCard {
  id: string;
  label: string;
  /** A short line over the title, such as an issue's key. */
  kicker?: string;
  icon?: string;
  /** Who it is for, as avatars at its foot. */
  people?: { name: string; src?: string }[];
  marks?: import('./collection.js').ItemMark[];
  badges?: import('./collection.js').ItemBadge[];
  status?: { tone: Tone; label?: string };
  /** It can't be moved. */
  fixed?: boolean;
}

/** A column of a board, in order, with its cards in order. */
export interface BoardColumn {
  id: string;
  label: string;
  /** A colour of its own (#4c9aff), drawn as a dot by its name. */
  color?: string;
  icon?: string;
  cards: BoardCard[];
}

/** Where a card moved on a board goes: its column, and its new neighbours there. */
export interface BoardDrop {
  column: string;
  after?: string;
  before?: string;
}

export interface BoardProps {
  columns: BoardColumn[];
  /** Names the board. */
  label: string;
  /** Runs on a press or Enter on a card. */
  onOpen?: (id: string) => void;
  /** A card's actions, on right-click, a long press or Shift+F10. */
  menu?: (card: BoardCard) => MenuItem[];
  /** The card shown now, marked. */
  current?: string;
  /**
   * While on, cards move with `onMove`: dragged (with a finger, by their grip) or with Alt and the arrows. The board
   * is marked as arranged, and a drag marks where the card would go.
   */
  arranging?: boolean;
  onMove?: (id: string, to: BoardDrop) => void;
  /** Whether a card may go there: false, or why not, refuses it. */
  canMove?: (id: string, to: BoardDrop) => boolean | string;
  /** A column's actions, in its head: its New. */
  columnMenu?: (column: BoardColumn) => MenuItem[];
  loading?: boolean;
}

// ---------- messages (kit/messages.tsx) ----------

/** People who reacted to a message the same way. */
export interface MessageReaction {
  emoji: string;
  count: number;
  /** Whether the reader is one of them. */
  mine: boolean;
  /** Some of their names, for the tooltip. */
  by?: string[];
}

export interface ReactionBarProps {
  reactions: MessageReaction[];
  /** Adds the reader's reaction, or takes it away when `mine`. Without it the bar only shows. */
  onToggle?: (emoji: string) => void;
  /** Names the bar. Default "Reactions". */
  label?: string;
}

/** One message of a timeline. */
export interface MessageListItem {
  id: string;
  /** Who wrote it; `id` tells two people of one name apart. */
  author: { name: string; src?: string; id?: string };
  at: Date;
  /** What it says, drawn by the module. */
  body: ReactNode;
  /** Files and pictures under the text. */
  media?: ReactNode;
  /** Draws the bar under the text; an empty list draws nothing. */
  reactions?: MessageReaction[];
  /** How many answered it in its thread. */
  replies?: { count: number; last?: Date };
  /** Marks it as edited. */
  edited?: boolean;
  /** Dims it: its text is gone. */
  deleted?: boolean;
  /** It mentions the reader: marked. */
  mentioned?: boolean;
  /** It is on its way to the hub. */
  pending?: boolean;
  /** Its actions: behind its menu button and as its context menu. */
  menu?: MenuItem[];
}

export interface MessageListProps {
  /** The messages, oldest first. */
  items: MessageListItem[];
  /** Names the timeline. */
  label: string;
  /** The first message the reader has not read: a line before it, and the list opens there. */
  unreadFrom?: string;
  /** A message to show: scrolled to, centred and marked. */
  focus?: string;
  /** Whether older messages are there to load; scrolling to the top asks for them. */
  hasOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
  /** Whether newer messages than the last shown are there to load: the jump button then asks for them. */
  hasNewer?: boolean;
  onJumpToLatest?: () => void;
  /** Called when the reader reaches the end or leaves it. */
  onAtEnd?: (atEnd: boolean) => void;
  /** Toggles the reader's reaction to a message. */
  onReact?: (id: string, emoji: string) => void;
  /** Opens a message's thread, from its replies. */
  onOpenThread?: (id: string) => void;
  loading?: boolean;
  error?: ListError;
  /** Drawn when there are none. */
  empty?: ReactNode;
  /** The locale of the times and days; the page's by default. */
  locale?: string;
}

// ---------- navigation (kit/navigation.tsx) ----------

export interface TrailProps {
  /** nav.trail(): each level drilled into, with a thing's siblings to switch to. */
  crumbs: Crumb[];
  /** Names the trail. Default "Trail". */
  label?: string;
}

/** Where a navigation part is drawn: a column of rows, an icon rail, the home screen's tiles, or a phone's drawer. */
export type NavForm = 'sidebar' | 'rail' | 'home' | 'drawer';

export interface NavLevelProps {
  /** nav.level() or nav.rootLevel(): the entries one level of navigation holds. */
  level: Level;
  form: NavForm;
  /** Names the navigation. */
  label?: string;
  /** Drawn between the level's header and its entries. */
  header?: ReactNode;
  /** Draws the level's head: its way up, its title and its switcher. Default true; a shell that draws them on a line of its own sets false. */
  scope?: boolean;
  /** Runs after an entry or item is picked: a drawer closes. */
  onPick?: () => void;
  /**
   * The navigation to arrange in place (customise mode): while set, the level is drawn for arranging, its entries and
   * groups dragged and their menus of how they open and where they go, each group with an Add.
   */
  arrange?: Nav;
}

export interface NavSectionProps {
  entry: SectionEntry;
  form: NavForm;
  /** Its entries are hidden. A section holding the current entry stays open. */
  folded?: boolean;
  /** Without it the heading does not fold. */
  onFold?: (folded: boolean) => void;
  children?: ReactNode;
}

export interface NavEntryProps {
  /** A page, a subject, or a collection shown on a page of its own. */
  entry: PageEntry | CollectionEntry;
  form: NavForm;
  onPick?: () => void;
}

export interface NavCollectionProps {
  /** A collection shown inline: its items under its heading, with its search, folders, groups and actions. */
  entry: CollectionEntry;
  form: NavForm;
  onPick?: () => void;
  /**
   * The whole of a pane that names it and holds its actions itself, such as the workbench's right side bar: no
   * heading, its search always there, and every item.
   */
  bare?: boolean;
  /**
   * Draws its search and folders (default). A pane that holds the query in its own head (a search behind an icon,
   * the view options in a menu: `queryMenu`) sets false.
   */
  query?: boolean;
}

export interface NavItemProps {
  item: Item;
  /** The collection it is in: what opening, its menu and renaming go through. */
  state: CollectionState;
  form: NavForm;
  /** Its depth in a tree. */
  depth?: number;
  onPick?: () => void;
}

export interface NavSetProps {
  /** The things open now: editor tabs, open chats. */
  entry: SetEntry;
  form: NavForm;
}

export interface CollectionProps {
  /** nav.collection(id, target). */
  state: CollectionState;
  /** How the items are laid out: columns, tiles, rows, or a column per group. */
  form: 'table' | 'tiles' | 'list' | 'board';
  label?: string;
  /** Where a table keeps its sort and column widths. Default the collection's id. */
  persist?: string;
  /** False leaves out its search and filters, for a shell that draws them elsewhere with CollectionQuery. */
  query?: boolean;
  /** "side" opens an item beside the collection, which stays in view, instead of in its place. */
  openAs?: 'side';
}

export interface CollectionQueryProps {
  state: CollectionState;
  /** A bar over a page, or a compact one in a narrow column (a pane's head): its filters behind one Filters button. */
  form: 'bar' | 'compact';
}

export interface HistoryArrowsProps {
  /** nav.stops(): right-click on an arrow lists them. */
  behind: Stop[];
  ahead: Stop[];
  onBack: () => void;
  onForward: () => void;
}

// ---------- tabs (kit/tabs.tsx) ----------

export interface TabItem {
  /** Stable id, passed to `onChange`. */
  id: string;
  label: string;
  icon?: string;
  /** A count after the label, shown while it is above zero. */
  count?: number;
  /** Greyed out: arrow keys still reach it, but it can't be chosen. */
  disabled?: boolean;
  /** Draws the tab's panel. When any tab has one, the part draws the chosen tab's panel under the strip. */
  render?: () => ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  /** Names the tab list. */
  label: string;
  /** The chosen tab's id. Controlled when set; a missing or disabled id shows the first enabled tab. */
  value?: string;
  /** The tab chosen at first when uncontrolled. Default the first enabled one. */
  defaultValue?: string;
  onChange?: (id: string) => void;
  /** "tabs" (the default) moves between sections; "segmented" draws a few short tabs in a track. */
  variant?: 'tabs' | 'segmented';
  /** The tabs share the strip's width, as a segmented strip on a phone may. */
  fill?: boolean;
  /** "manual": arrow keys only move focus and Enter or Space chooses, for panels that take time to draw. */
  activation?: 'automatic' | 'manual';
  /** Keeps every panel mounted, hidden while another tab is chosen, so local state such as a draft stays. */
  keepMounted?: boolean;
  /** Draws a close button on each tab, and Delete on a focused tab closes it. The caller removes it from `tabs`. */
  onClose?: (id: string) => void;
  /** Accessible name of a tab's close button. Default "Close <label>". */
  closeLabel?: (tab: TabItem) => string;
  /**
   * A tab's actions, in its context menu (a right-click, a long press, Shift+F10 or the menu key on it). With
   * `onClose` the menu ends with Close and Close others.
   */
  menu?: (tab: TabItem) => MenuItem[];
  /** Content after the strip that stays in view while the tabs scroll, such as a button that adds a tab. */
  end?: ReactNode;
}

// ---------- shell parts (kit/shell.tsx) ----------

/**
 * The bar across the top of a shell: the app's mark, where the person is, and the shell's own controls. A layout
 * fills its slots; a shell that overrides the part restyles every layout's bar at once.
 */
export interface AppBarProps {
  /** The app's mark, at the start: home and the app's menu. */
  mark?: ReactNode;
  /** Before the mark: a phone's way back. */
  lead?: ReactNode;
  /** After the mark: the history arrows and the way here. */
  trail?: ReactNode;
  /** The middle, on the window's centre line: a title, or the search. Drawn in the bar's grid, so it may span rows. */
  center?: ReactNode;
  /** The end: actions, status and the shell's controls. */
  end?: ReactNode;
  /** `md` (default) is the immersive bar's height; `sm` is a dense layout's. */
  size?: 'sm' | 'md';
  /**
   * The bar is the window's title bar (a desktop app without a frame): it drags the window, and keeps clear of the
   * window's own controls.
   */
  window?: boolean;
  label?: string;
  className?: string;
}

export interface PaletteCommand {
  /** Unique across the palette's sections. */
  id: string;
  label: string;
  /** Quiet text after the label: where it lives, a record's kind. Matched after the label. */
  hint?: string;
  icon?: string;
  /** A shortcut such as "mod+b", shown at the end. */
  shortcut?: string;
  /** More words the search matches. */
  keywords?: string[];
  run: () => void;
}

export interface PaletteSection {
  title: string;
  commands: PaletteCommand[];
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** The results for what is typed (trimmed; empty before typing), section by section. The palette ranks them. */
  search: (text: string) => PaletteSection[];
  /** What `>` lists. */
  actions?: PaletteSection[];
  /** What `:` lists: the views of what is open. */
  views?: PaletteCommand[];
  placeholder?: string;
  label?: string;
}

/** A pane size: percent as a number, or a string in %, px or rem. */
export type SplitSize = number | `${number}%` | `${number}px` | `${number}rem`;

export interface SplitProps {
  first: ReactNode;
  second: ReactNode;
  /** Keeps the sizes on the device under this name. */
  id?: string;
  orientation?: 'horizontal' | 'vertical';
  /** The sized pane's size, min and max: percent as numbers, or strings in px, rem or %. Default 30, 15 and 70. */
  size?: SplitSize;
  min?: SplitSize;
  max?: SplitSize;
  /** Size the second pane instead of the first (a panel at the end). */
  end?: boolean;
  /** The sized pane folds away when dragged past its minimum, or with Enter on the handle. */
  collapsible?: boolean;
  /** Names the handle. Default "Resize". */
  label?: string;
}

export interface AppearanceSettingsProps {
  /** Default: the page's (appearance()). */
  appearance?: Appearance;
}

// ---------- text and code (kit/text.tsx) ----------

export interface CodeError {
  /** The line, by its shown number. */
  line: number;
  /** Columns, from 0: where the underline starts and the one after it ends. */
  from: number;
  to: number;
  /** What is wrong, shown under the line. */
  message?: string;
}

export interface CodeBlockProps {
  code: string;
  /** For the colours: ts, js, tsx, rust, py, sh, go, json, css, yaml, toml. Anything else is plain. */
  language?: string;
  /** In the bar: a file name. Default: the language. */
  title?: string;
  /** The first line's number. Default 1. */
  startLine?: number;
  /** Default true. */
  lineNumbers?: boolean;
  /** A line to mark, by its shown number. */
  currentLine?: number;
  /** Problems, drawn as a wavy underline with the message under the line. */
  errors?: CodeError[];
  /** A copy button in the bar. Default true. */
  copy?: boolean;
  /** More buttons in the bar. */
  actions?: ReactNode;
  /** No bar: the code alone. */
  bare?: boolean;
  /** Wrap long lines instead of scrolling sideways. */
  wrap?: boolean;
  /** Past this height the code scrolls. */
  maxHeight?: string;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  /** Keeps a line's node when lines are added: a sequence number. */
  id?: string | number;
  text: string;
  /** When it was logged: an ISO time, milliseconds or a Date. Shown as the reader's time of day. */
  at?: string | number | Date;
  /** Default info. */
  level?: LogLevel;
}

export interface LogViewerProps {
  /** Oldest first. */
  entries: readonly LogEntry[];
  /** In the head. Default "Output". */
  title?: ReactNode;
  /** Names the log. Default "Log". */
  label?: string;
  /** Keep the newest line in view while the reader is at the bottom. Default true. */
  follow?: boolean;
  /** Wrap long lines. The reader can switch it; this sets where it starts. */
  wrap?: boolean;
  /** Show each line's time. */
  timestamps?: boolean;
  /** A copy button for the whole log. Default true. */
  copy?: boolean;
  /** More buttons in the head. */
  actions?: ReactNode;
  /** Shown while there are no lines. Default "No output yet." */
  empty?: ReactNode;
  /** The scrolling box's height. Default 320px. */
  height?: string;
  /** No head and no edge. */
  bare?: boolean;
  /**
   * The log is the pane's content: it fills the pane edge to edge, without a box or a title of its own, and its Wrap,
   * Copy and `actions` go to the page's head (`PageHead`). `height` is ignored.
   */
  fill?: boolean;
}

export interface JsonViewProps {
  value: unknown;
  /** Names the tree. Default "JSON". */
  label?: string;
  /** How many levels start open. Default 1. */
  open?: number;
  /** A copy button for the whole value. Default true. */
  copy?: boolean;
}

export interface CopyBlockProps {
  /** The text to show and copy: a command, a token, an address. */
  text: string;
  /** Names it, above the box. */
  label?: string;
  /** Hidden behind dots until shown. */
  secret?: boolean;
  /** Keep line breaks and let it grow, for a script. */
  multiline?: boolean;
}

// ---------- widgets (kit/widgets.tsx) ----------

/** A widget's one colour: the accent or a tone. Only its moving part takes it. */
export type WidgetHue = 'accent' | 'ok' | 'warn' | 'danger' | 'info';

export interface WidgetProps {
  /** What it shows: "CPU", "Deploy". A word or two. */
  title?: ReactNode;
  /** A large figure in the widget's hue, for a reading: 48 with unit "req/s". */
  figure?: ReactNode;
  /** At the end of the head: a value, an ETA, a state. */
  value?: ReactNode;
  /** After the figure, or after the value when there is no figure. */
  unit?: ReactNode;
  /** Default accent. */
  hue?: WidgetHue;
  /** row: one line; sm: the head and a slim live part; md (default); lg: a larger figure and the detail. */
  size?: 'row' | 'sm' | 'md' | 'lg';
  /** Labels spread under the live part, like an axis: ["-1h", "now"]. */
  axis?: string[];
  /** One line of context under it. */
  caption?: ReactNode;
  /** Detail at the bottom, at lg. */
  foot?: ReactNode;
  /** Names the widget when the title is not text or there is none. */
  label?: string;
  /** Makes the whole widget a button. */
  onOpen?: () => void;
  /** The live part: a sparkline, a gauge, a ring, meters, an uptime strip, a progress bar. */
  children?: ReactNode;
}

export interface SparklineProps {
  /** Recent values, oldest first, scaled to the largest. */
  values: number[];
  /** Names it, with what it shows: "Requests, last hour". */
  label: string;
  /** bars (default) rise from the bottom; wave is centred, for a rate or a level. */
  variant?: 'bars' | 'wave';
}

export interface GaugeProps {
  /** 0 to 100. */
  value: number;
  label: string;
  /** Under the arc. Default the percentage. */
  display?: string;
}

export interface RingProps {
  /** 0 to 100. */
  value: number;
  label: string;
  /** sm 20px (default), for a row widget; md 36px, with the value inside. */
  size?: 'sm' | 'md';
}

export interface UptimeProps {
  /** One cell per period, oldest first: up takes the hue, down is danger, none is empty. */
  days: ('up' | 'down' | 'none')[];
  label: string;
}

export interface Meter {
  label: string;
  /** 0 to 100. */
  value: number;
  /** At the end of the row: "64%", "11.2 GB". Default the percentage. */
  display?: string;
  /** The bar's colour. Default: the next label hue, so each row differs. */
  hue?: Hue | 'accent';
}

export interface MetersProps {
  items: Meter[];
  label: string;
}

// ---------- forms (kit/forms.tsx) ----------

export interface SchemaFormProps {
  /** The facet the type is in. */
  facet: Facet;
  /** A struct type of the facet, by name or ID. */
  type: string | number;
  /** Also read annotations named `<prefix>x` as `ui.x`: "rookery.ui.". */
  prefix?: string;
  /** Choices for fields, by key, fetched once the form is open; they make the fields enums. */
  choices?: Record<string, string[]>;
  /** The value to start from; each field without one starts at its ui.default. */
  value?: Record<string, unknown>;
  /** Each change, as the struct's value. */
  onChange?: (value: Record<string, unknown>) => void;
  /** Without it there is no submit button. Gets the struct's value. */
  onSubmit?: (value: Record<string, unknown>) => void | Promise<void>;
  submit?: string;
  /** Problems by field key, such as a check's (problemsAt turns Sparrow problems into these). */
  problems?: Record<string, string>;
  actions?: ReactNode;
}

export interface RowEditorProps {
  /** One per column: what each row holds, drawn with its kind's control. */
  columns: FieldSpec[];
  value: Record<string, unknown>[];
  onChange: (rows: Record<string, unknown>[]) => void;
  /** Names the list: "Environment variables". */
  label: string;
  /** The add button's text. Default "Add". */
  add?: string;
  /** A new row's values. Default: the columns' defaults. */
  newRow?: () => Record<string, unknown>;
  /** A row's name, for its remove button and its card on a phone. Default: its first column, or "Row n". */
  title?: (row: Record<string, unknown>, index: number) => string;
  /** Problems by "<index>.<key>". */
  problems?: Record<string, string>;
  /** Shown while there are no rows. */
  empty?: ReactNode;
  /** At most this many rows. */
  max?: number;
  readOnly?: boolean;
}

export interface SettingRowProps {
  label: ReactNode;
  /** The group it belongs to, before the label as "Category: Label", as a settings editor names a setting. */
  category?: ReactNode;
  /** What it does, under the label. */
  description?: ReactNode;
  /** The control's id, so the label names it. */
  for?: string;
  /** The control: a switch, a select, a button. */
  children: ReactNode;
  /** Marks a setting that destroys or cannot be undone. */
  danger?: boolean;
  /** A settings editor's row: the control under the text at a field's width, or beside it in an `sp-inspector` box; else it sits at the row's end. */
  stack?: boolean;
  /** Set here, away from where it would come from: a dot before the label says so. */
  modified?: boolean;
  /** Shown faint: it can't be set here. */
  dim?: boolean;
  /** Small badges after the label: locked, needs a restart. */
  marks?: ReactNode;
  /** A line under the control: its key, where its value comes from. */
  meta?: ReactNode;
  /** Its actions (reset, copy its key): its context menu, and behind a button that shows on hover and focus, always on a touch screen. */
  menu?: readonly MenuItem[];
}

// sparrow.terminal@1 (kit/terminal.tsx; the stream follows herdr core's attach, kit/terminal-stream.ts).

/** A terminal's attach stream. The part draws what onData gives and sends the rest back. */
export interface TerminalStream {
  /**
   * Bytes from the program: the first paint, then its output. Returns the unsubscribe. A provider keeps what
   * arrives before the first subscriber and hands it to that one, and onClose reports an end that came first.
   */
  onData(fn: (bytes: Uint8Array) => void): () => void;
  /** The stream ended; reason when the provider gives one. */
  onClose?(fn: (reason?: string) => void): () => void;
  /** The terminal's size changed elsewhere (hc's resize_notifications), for an observer or a smaller viewer. */
  onResize?(fn: (cols: number, rows: number) => void): () => void;
  /**
   * Input for the program. automatic is true for replies the emulator made to the program's queries (cursor
   * position, device attributes, colours), which hc sends as AUTOMATIC_INPUT so they don't count as typing.
   */
  input(bytes: Uint8Array, automatic: boolean): void;
  /** n bytes from onData are drawn: the provider may send that much more (hc's CREDIT). */
  credit(n: number): void;
  /** The part fits its pane at this size. */
  resize(cols: number, rows: number): void;
  /** The part gained or lost focus (hc's FOCUS; the core answers a program that asked with CSI I or CSI O). */
  focus(focused: boolean): void;
  /** Viewer facts for the core (hc's FACTS), passed through as the provider defines them. */
  facts?(payload: Uint8Array): void;
  /** Watching only: the part sends no input. */
  readonly observe?: boolean;
}

export interface TerminalProps {
  /** The attach stream, read once when the part mounts: to change streams, draw a new part (keyed on it). */
  stream: TerminalStream;
  /** Names the terminal for assistive technology, such as "Shell on web-1". */
  label: string;
  /** The program set its title (OSC 0 or 2). */
  onTitle?: (title: string) => void;
  /** The program told its working directory (OSC 7), as a path. */
  onCwd?: (cwd: string) => void;
  /** Opens an OSC 8 or detected link. Default: a new window, which a desktop shell sends to the system browser. */
  onLink?: (url: string) => void;
  /** Asks before the program sets the clipboard (OSC 52). Resolves true to allow. Default: refuse. */
  confirmClipboard?: (text: string) => Promise<boolean>;
  /** Lines kept above the screen. Default 10000. */
  scrollback?: number;
  /** Font size in px. Default from --sp-term-font-size. */
  fontSize?: number;
  /** The phone key row (Esc, Tab, Ctrl, Alt, arrows, | ~ /). Default: on a phone. */
  keyRow?: boolean;
  /** Focus when it mounts. */
  autoFocus?: boolean;
}

/** Every sparrow.*@1 part and its props, for typed part() and override() calls. */
export type WidgetGridState = 'idle' | 'moving' | 'resizing';

/** sparrow.widget-grid@1: widgets placed by cell on a 12-column grid. */
export interface WidgetGridProps<T extends GridItem = GridItem> extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onChange'> {
  /** The layout. Items have a position and a size in cells (12 columns), and may name limits. */
  items: T[];
  /** Items can be arranged: dragged, resized by their corner, or moved with the arrow keys (Shift resizes). */
  editing?: boolean;
  /** Height of a row in px. Default 80. */
  rowHeight?: number;
  /** Names the grid for assistive technology. */
  label: string;
  /** Names an item while editing. Default its id. */
  itemLabel?: (item: T) => string;
  /**
   * Items with nothing to show. Outside editing they take no space and the items below move up; while editing they
   * keep their cell, so they can be moved and removed. The stored layout never changes for it.
   */
  empty?: readonly string[];
  /**
   * Outside editing each item is as tall as its content, never taller than its size, and the rest moves up. Default
   * true. Off, every item keeps its size (charts that should keep the height the person gave them).
   */
  fit?: boolean;
  /** Stacks the items at any width, as a phone does. Default: below 640px of the grid's own width. */
  stacked?: boolean;
  /**
   * An item's actions while editing: a menu button in the row under it, where it covers nothing, and its context menu
   * (right-click, long press, Shift+F10).
   */
  menu?: (item: T) => MenuItem[];
  /** The layout after a move or a resize ended. Dragging shows the result without calling this. */
  onChange?: (items: T[]) => void;
  /** An item's content. */
  children: (item: T, state: WidgetGridState) => ReactNode;
}


/** sparrow.widget-board@1: a board hosted around a view's content, whose zones sit anywhere inside it. */
export interface WidgetBoardProps<X = unknown> {
  /** The board (`createWidgetBoard`): a person's layout of an area. */
  board: WidgetBoardState<X>;
  children: ReactNode;
}

/** sparrow.widget-board-actions@1: the board's actions as buttons, for a view without a head of its own. */
export interface WidgetBoardActionsProps<X = unknown> {
  board: WidgetBoardState<X>;
}

/** sparrow.widget-zone@1: the widgets of one zone of a board, where the view puts it. */
export interface WidgetZoneProps<X = unknown> {
  board: WidgetBoardState<X>;
  /** The zone's id, from the area's `zones`. */
  zone: string;
  /** Where a chip's card and the settings open. Default by the zone's layout. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** For a grid zone: the height of a row in px. */
  rowHeight?: number;
  className?: string;
}

/** sparrow.widget-rows@1: the widgets of some zones that grew to a full row while they have something to act on. */
export interface WidgetRowsProps<X = unknown> {
  board: WidgetBoardState<X>;
  zones: string[];
  side?: 'top' | 'right' | 'bottom' | 'left';
  className?: string;
}

/**
 * sparrow.widget-dashboard@1: a whole area as one view (Home, a project's overview): the board, its zones in order,
 * and while editing the bar with Reset, Share and Done.
 */
export interface WidgetDashboardProps<X = unknown> {
  board: WidgetBoardState<X>;
  /** For a grid zone: the height of a row in px. */
  rowHeight?: number;
  /** Drawn in place of the zones while no widget is placed and the board is not being edited. */
  empty?: ReactNode;
}

export interface KitParts {
  'sparrow.terminal@1': TerminalProps;
  'sparrow.schema-form@1': SchemaFormProps;
  'sparrow.row-editor@1': RowEditorProps;
  'sparrow.setting-row@1': SettingRowProps;
  'sparrow.code-block@1': CodeBlockProps;
  'sparrow.log-viewer@1': LogViewerProps;
  'sparrow.json-view@1': JsonViewProps;
  'sparrow.copy-block@1': CopyBlockProps;
  'sparrow.widget@1': WidgetProps;
  'sparrow.sparkline@1': SparklineProps;
  'sparrow.gauge@1': GaugeProps;
  'sparrow.ring@1': RingProps;
  'sparrow.uptime@1': UptimeProps;
  'sparrow.meters@1': MetersProps;
  'sparrow.widget-grid@1': WidgetGridProps;
  'sparrow.widget-board@1': WidgetBoardProps;
  'sparrow.widget-board-actions@1': WidgetBoardActionsProps;
  'sparrow.widget-zone@1': WidgetZoneProps;
  'sparrow.widget-rows@1': WidgetRowsProps;
  'sparrow.widget-dashboard@1': WidgetDashboardProps;
  'sparrow.list-row@1': ListRowProps;
  'sparrow.filter-bar@1': FilterBarProps;
  'sparrow.selection-bar@1': SelectionBarProps;
  'sparrow.tree@1': TreeProps;
  'sparrow.board@1': BoardProps;
  'sparrow.message-list@1': MessageListProps;
  'sparrow.reaction-bar@1': ReactionBarProps;
  'sparrow.trail@1': TrailProps;
  'sparrow.actions@1': ActionsProps;
  'sparrow.nav-level@1': NavLevelProps;
  'sparrow.nav-section@1': NavSectionProps;
  'sparrow.nav-entry@1': NavEntryProps;
  'sparrow.nav-collection@1': NavCollectionProps;
  'sparrow.nav-item@1': NavItemProps;
  'sparrow.nav-set@1': NavSetProps;
  'sparrow.collection@1': CollectionProps;
  'sparrow.collection-query@1': CollectionQueryProps;
  'sparrow.history-arrows@1': HistoryArrowsProps;
  'sparrow.tabs@1': TabsProps;
  'sparrow.app-bar@1': AppBarProps;
  'sparrow.command-palette@1': CommandPaletteProps;
  'sparrow.split@1': SplitProps;
  'sparrow.appearance-settings@1': AppearanceSettingsProps;
  'sparrow.popover@1': PopoverProps;
  'sparrow.hover-card@1': HoverCardProps;
  'sparrow.context-menu@1': ContextMenuProps;
  'sparrow.sheet@1': SheetProps;
  'sparrow.text-field@1': TextFieldProps;
  'sparrow.search-field@1': SearchFieldProps;
  'sparrow.text-area@1': TextAreaProps;
  'sparrow.number-field@1': NumberFieldProps;
  'sparrow.password-input@1': PasswordInputProps;
  'sparrow.switch@1': SwitchProps;
  'sparrow.checkbox@1': CheckboxProps;
  'sparrow.radio-group@1': RadioGroupProps;
  'sparrow.segmented@1': SegmentedProps;
  'sparrow.slider@1': SliderProps;
  'sparrow.select@1': SelectProps;
  'sparrow.combobox@1': ComboboxProps;
  'sparrow.color-field@1': ColorFieldProps;
  'sparrow.tag-input@1': TagInputProps;
  'sparrow.date-picker@1': DatePickerProps;
  'sparrow.time-input@1': TimeInputProps;
  'sparrow.inline-field@1': InlineFieldProps;
  'sparrow.tooltip@1': TooltipProps;
  'sparrow.info-tip@1': InfoTipProps;
  'sparrow.avatar@1': AvatarProps;
  'sparrow.avatar-stack@1': AvatarStackProps;
  'sparrow.identicon@1': IdenticonProps;
  'sparrow.count@1': CountProps;
  'sparrow.chip@1': ChipProps;
  'sparrow.status-dot@1': StatusDotProps;
  'sparrow.kbd@1': KbdProps;
  'sparrow.truncate@1': TruncateProps;
  'sparrow.skeleton@1': SkeletonProps;
  'sparrow.spinner@1': SpinnerProps;
  'sparrow.progress@1': ProgressProps;
  'sparrow.icon@1': IconProps;
  'sparrow.button@1': ButtonProps;
  'sparrow.icon-button@1': IconButtonProps;
  'sparrow.menu@1': MenuProps;
  'sparrow.badge@1': BadgeProps;
  'sparrow.state@1': StateProps;
  'sparrow.callout@1': CalloutProps;
  'sparrow.empty@1': EmptyProps;
  'sparrow.stat@1': StatProps;
  'sparrow.props@1': PropsProps;
  'sparrow.rows@1': RowsProps;
  'sparrow.table@1': TableProps;
  'sparrow.value@1': ValueProps;
  'sparrow.field@1': FieldProps;
  'sparrow.form@1': FormProps;
  'sparrow.dialog@1': DialogProps;
  'sparrow.flow@1': FlowProps;
  'sparrow.confirm@1': ConfirmProps;
  'sparrow.prompt@1': PromptProps;
  'sparrow.toasts@1': ToastsProps;
  'sparrow.field.text@1': ControlProps<string>;
  'sparrow.field.longtext@1': ControlProps<string>;
  'sparrow.field.number@1': ControlProps<number | undefined>;
  'sparrow.field.boolean@1': ControlProps<boolean>;
  'sparrow.field.enum@1': ControlProps<string>;
  'sparrow.field.secret@1': ControlProps<string>;
  'sparrow.field.date@1': ControlProps<string>;
  'sparrow.field.datetime@1': ControlProps<Date | undefined>;
  'sparrow.field.bytes@1': ControlProps<number | undefined>;
  'sparrow.field.tags@1': ControlProps<string[]>;
  'sparrow.field.json@1': ControlProps<unknown>;
  'sparrow.field.richtext@1': ControlProps<string>;
  'sparrow.field.currency@1': ControlProps<number | undefined>;
  'sparrow.field.ref@1': ControlProps<string>;
  'sparrow.field.blob@1': ControlProps<Uint8Array | undefined>;
  'sparrow.field.vector@1': ControlProps<number[] | undefined>;
}
