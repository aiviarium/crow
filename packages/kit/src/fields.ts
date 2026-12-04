// FieldSpecs, their validation, and FieldSpecs from a facet's struct types.

import { schema, T, type Facet, type TypeRef } from '@aiviarium/sparrow';
import type { Tone } from './nav.js';

/** The kinds the default kit draws. Shells may add more. */
export const FIELD_KINDS = ['text', 'longtext', 'richtext', 'number', 'currency', 'bytes', 'boolean', 'enum', 'secret', 'date', 'datetime', 'tags', 'ref', 'blob', 'vector', 'json'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export interface FieldOption {
  value: string;
  label?: string;
  /** A line under the label where the options are listed. */
  help?: string;
  tone?: Tone;
}

export interface FieldSpec {
  key: string;
  kind: FieldKind | (string & {});
  title?: string;
  help?: string;
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  unit?: string;
  mono?: boolean;
  format?: string;
  options?: FieldOption[];
  segmented?: boolean;
  slider?: boolean;
  /** A secret that is already set. */
  stored?: boolean;
  /** The heading a form draws the field under. */
  group?: string;
  /** What a form starts the field at when it has no value. */
  default?: unknown;
}

/** "createdAt" → "Created at". */
export function titleOf(spec: Pick<FieldSpec, 'key' | 'title'>): string {
  if (spec.title) return spec.title;
  const words = spec.key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const empty = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Problems by field key; an empty object when the value is fine. */
export function validate(fields: readonly FieldSpec[], value: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.readOnly) continue;
    const v = value[f.key];
    if (empty(v)) {
      if (f.required && f.kind !== 'boolean' && !(f.kind === 'secret' && f.stored)) out[f.key] = 'Required.';
      continue;
    }
    if (typeof v === 'number') {
      if (Number.isNaN(v)) out[f.key] = 'Not a number.';
      else if (f.min !== undefined && v < f.min) out[f.key] = `At least ${f.min}.`;
      else if (f.max !== undefined && v > f.max) out[f.key] = `At most ${f.max}.`;
      else if (f.step === 1 && !Number.isInteger(v)) out[f.key] = 'A whole number.';
    }
    if (typeof v === 'string' && f.maxLength !== undefined && v.length > f.maxLength) out[f.key] = `At most ${f.maxLength} characters.`;
    if (v instanceof Date && Number.isNaN(v.getTime())) out[f.key] = 'Not a valid date and time.';
    if (v instanceof Uint8Array && f.maxLength !== undefined && v.length > f.maxLength) out[f.key] = `At most ${f.maxLength.toLocaleString()} bytes.`;
    if (Array.isArray(v) && f.kind === 'vector' && f.maxLength !== undefined && v.length !== f.maxLength) out[f.key] = `${f.maxLength} numbers.`;
    if (v instanceof JsonText) out[f.key] = v.error;
  }
  return out;
}

/** What a json or vector control holds while its text does not parse; validate() reports it. */
export class JsonText {
  constructor(
    readonly text: string,
    readonly error: string,
  ) {}
}

// ---------------------------------------------------------------------------------------------------------------
// From the schema
// ---------------------------------------------------------------------------------------------------------------

/** Reads `ui.x`, or `<prefix>x` when a prefix is given and `ui.x` is not set (a kit that names them its own way). */
const annOf =
  (prefix: string | undefined) =>
  (a: Record<string, unknown> | undefined, k: string): unknown =>
    a ? (a[k] ?? (prefix && k.startsWith('ui.') ? a[prefix + k.slice(3)] : undefined)) : undefined;
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'bigint' ? Number(v) : undefined;
const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const TONES: readonly string[] = ['neutral', 'info', 'ok', 'warn', 'danger'];

interface Resolved {
  kind: string;
  optional: boolean;
  spec: Partial<FieldSpec>;
}

function resolve(facet: Facet, t: TypeRef, ann: ReturnType<typeof annOf>, depth = 0): Resolved {
  const out = (kind: string, spec: Partial<FieldSpec> = {}): Resolved => ({ kind, optional: false, spec });
  if (depth > 16) return out('json');
  if (Array.isArray(t)) {
    if (t[0] === 2) return { ...resolve(facet, t[1], ann, depth + 1), optional: true };
    if (t[0] === 0 && base(facet, t[1]) === T.string) return out('tags');
    if (t[0] === 0 && (base(facet, t[1]) === T.float32 || base(facet, t[1]) === T.float64)) return out('vector');
    return out('json');
  }
  switch (t) {
    case T.bool:
      return out('boolean');
    case T.int:
    case T.uint:
      return out('number', { step: 1, ...(t === T.uint ? { min: 0 } : {}) });
    case T.float32:
    case T.float64:
      return out('number');
    case T.string:
      return out('text');
    case T.bytes:
      return out('blob');
    case T.timestamp:
      return out('datetime');
    case T.uuid:
      return out('text', { mono: true });
  }
  const def = facet.types.find((d) => d.id === t);
  if (def?.kind === 'alias') return resolve(facet, def.target, ann, depth + 1);
  if (def?.kind === 'enum') {
    const prefix = `${def.name}.`;
    const options = def.values.flatMap((id): FieldOption[] => {
      const s = facet.sigils.find((x) => x.id === id);
      if (!s) return [];
      const o: FieldOption = { value: s.name.length > prefix.length && s.name.startsWith(prefix) ? s.name.slice(prefix.length) : s.name };
      const label = text(ann(s.annotations, 'ui.label'));
      const tone = text(ann(s.annotations, 'ui.tone'));
      if (label) o.label = label;
      if (tone && TONES.includes(tone)) o.tone = tone as Tone;
      return [o];
    });
    return out('enum', { options });
  }
  return out('json');
}

// The builtin a reference ends at through aliases, or undefined.
function base(facet: Facet, t: TypeRef): number | undefined {
  for (let i = 0; i < 16; i++) {
    if (Array.isArray(t)) return undefined;
    if (t <= 11) return t;
    const d = facet.types.find((x) => x.id === t);
    if (d?.kind !== 'alias') return undefined;
    t = d.target;
  }
  return undefined;
}

export interface FieldsForOptions {
  /** Also read annotations named `<prefix>x` as `ui.x`, for a kit that names its own: "rookery.ui.". */
  prefix?: string;
}

/**
 * FieldSpecs for a struct type of a facet, by name or ID: one per field that is not removed or
 * hidden, in tag order. Throws when the type is not a struct (or an alias of one).
 */
export function fieldsFor(facet: Facet, type: string | number, options: FieldsForOptions = {}): FieldSpec[] {
  const ann = annOf(options.prefix);
  let def = facet.types.find((d) => d.name === type || d.id === type);
  for (let i = 0; def?.kind === 'alias' && i < 16; i++) {
    const target = def.target;
    def = typeof target === 'number' ? facet.types.find((d) => d.id === target) : undefined;
  }
  if (def?.kind !== 'struct') throw new Error(`${facet.name}: ${String(type)} is not a struct type`);
  const fields = [...def.fields].sort((a, b) => a.tag - b.tag);
  const out: FieldSpec[] = [];
  for (const f of fields) {
    const a = f.annotations;
    if (schema.isRemoved(f) || flag(ann(a, 'ui.hidden'))) continue;
    const r = resolve(facet, f.type, ann);
    let kind = r.kind;
    if (kind === 'text' && flag(ann(a, 'ui.multiline'))) kind = 'longtext';
    if (kind === 'text' && flag(ann(a, 'ui.secret'))) kind = 'secret';
    kind = text(ann(a, 'ui.kind')) ?? kind;
    const spec: FieldSpec = { key: f.name, kind, ...r.spec };
    const optional = r.optional || schema.isOptional(f);
    if (!optional && kind !== 'boolean') spec.required = true;
    if ((f.flags & schema.FieldFlags.deprecated) !== 0 || flag(ann(a, 'ui.readOnly'))) spec.readOnly = true;
    const set = <K extends keyof FieldSpec>(k: K, v: FieldSpec[K] | undefined) => {
      if (v !== undefined) spec[k] = v;
    };
    set('title', text(ann(a, 'ui.label')));
    set('help', text(ann(a, 'ui.help')));
    set('placeholder', text(ann(a, 'ui.placeholder')));
    set('maxLength', num(ann(a, 'ui.maxLength')));
    set('min', num(ann(a, 'ui.min')));
    set('max', num(ann(a, 'ui.max')));
    set('step', num(ann(a, 'ui.step')));
    set('unit', text(ann(a, 'ui.unit')));
    set('mono', flag(ann(a, 'ui.mono')));
    set('format', text(ann(a, 'ui.format')));
    set('group', text(ann(a, 'ui.group')));
    const choices = ann(a, 'ui.choices');
    if (Array.isArray(choices) && choices.length) {
      spec.kind = 'enum';
      spec.options = choices.map((c) => ({ value: String(c) }));
    }
    const d = ann(a, 'ui.default');
    if (d !== undefined) {
      spec.default = d;
      // A secret with a default needs nothing typed.
      if (spec.kind === 'secret') spec.required = false;
    }
    out.push(spec);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Forms over fields
// ---------------------------------------------------------------------------------------------------------------

const blank = (v: unknown) => v === undefined || v === null || v === '';

/** A form's starting values: each field's default under what is already set. */
export function startValues(fields: readonly FieldSpec[], current: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (f.default !== undefined) out[f.key] = f.default;
  for (const [k, v] of Object.entries(current)) if (v !== undefined) out[k] = v;
  return out;
}

/** The fields by group: ungrouped first, then each group in the order its first field comes. */
export function grouped<F extends Pick<FieldSpec, 'group'>>(fields: readonly F[]): { group?: string; fields: F[] }[] {
  const out: { group?: string; fields: F[] }[] = [];
  for (const f of fields) {
    let g = out.find((x) => x.group === f.group);
    if (!g) {
      g = { group: f.group, fields: [] };
      if (f.group === undefined) out.unshift(g);
      else out.push(g);
    }
    g.fields.push(f);
  }
  return out;
}

/** A form's value as a struct's: blank fields that are not required left out, a blank boolean false, a blank required text "". */
export function structValue(fields: readonly FieldSpec[], v: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const x = v[f.key];
    if (blank(x)) {
      if (f.kind === 'boolean') out[f.key] = false;
      else if (f.required && (f.kind === 'text' || f.kind === 'longtext' || f.kind === 'richtext')) out[f.key] = '';
      continue;
    }
    out[f.key] = x;
  }
  return out;
}

/** The fields with these choices, by field key, as enums: a list fetched once the form is open. */
export function withChoices(fields: readonly FieldSpec[], choices: Record<string, readonly string[]>): FieldSpec[] {
  return fields.map((f) => {
    const c = choices[f.key];
    return c?.length ? { ...f, kind: 'enum', options: c.map((value) => ({ value })) } : f;
  });
}

/** Sparrow problems as a form's: by the field their path names after `prefix`, and the rest as text. */
export function problemsAt(problems: readonly { path: readonly string[]; message: string }[], prefix: readonly string[] = []): { byField: Record<string, string>; other: string[] } {
  const byField: Record<string, string> = {};
  const other: string[] = [];
  for (const p of problems) {
    const at = prefix.every((x, i) => p.path[i] === x) ? p.path.slice(prefix.length) : undefined;
    if (at?.[0] && byField[at[0]] === undefined) byField[at[0]] = p.message;
    else other.push(p.message);
  }
  return { byField, other };
}
