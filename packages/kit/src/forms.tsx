/// <reference lib="dom" />
// A form from a struct type's annotations, an editor for a list of rows, and a settings row.

import { useId, useMemo, useRef, type CSSProperties } from 'react';
import { def } from './def.js';
import { fieldsFor, startValues, structValue, titleOf, withChoices, type FieldSpec } from './fields.js';
import { Control, Field, Form, Icon, IconButton, Menu, labelIdOf, textOf } from './kit.js';
import { itemMenu } from './menus.js';

// ---------- schema form ----------

export const SchemaForm = def('sparrow.schema-form@1', (p) => {
  const fields = useMemo<FieldSpec[]>(() => {
    const out = fieldsFor(p.facet, p.type, { prefix: p.prefix });
    return p.choices ? withChoices(out, p.choices) : out;
  }, [p.facet, p.type, p.prefix, p.choices]);
  return (
    <Form
      fields={fields}
      value={p.value}
      problems={p.problems}
      submit={p.submit}
      actions={p.actions}
      onChange={(v) => p.onChange?.(structValue(fields, v))}
      onSubmit={p.onSubmit ? (v) => p.onSubmit!(structValue(fields, v)) : undefined}
    />
  );
});

// ---------- row editor ----------

export const RowEditor = def('sparrow.row-editor@1', (p) => {
  const base = useId();
  const titleAt = (i: number) => {
    const row = p.value[i] ?? {};
    if (p.title) return p.title(row, i);
    const first = p.columns[0];
    const v = first ? row[first.key] : undefined;
    return v !== undefined && v !== '' && typeof v !== 'object' ? textOf(v) : `Row ${i + 1}`;
  };
  const set = (i: number, key: string, v: unknown) => p.onChange(p.value.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  const remove = (i: number) => {
    const nextLen = p.value.length - 1;
    p.onChange(p.value.filter((_, j) => j !== i));
    // Focus goes to the row that took its place, or the add button.
    queueMicrotask(() => {
      const next = document.getElementById(`${base}-${Math.min(i, nextLen)}-${p.columns[0]?.key}`) ?? document.getElementById(`${base}-add`);
      next?.focus();
    });
  };
  const add = () => {
    const n = p.value.length;
    p.onChange([...p.value, p.newRow ? p.newRow() : startValues(p.columns)]);
    queueMicrotask(() => document.getElementById(`${base}-${n}-${p.columns[0]?.key}`)?.focus());
  };
  const full = p.max !== undefined && p.value.length >= p.max;
  return (
    <div
      className="sp-row-editor"
      data-part="row-editor"
      role="group"
      aria-label={p.label}
      style={{ ['--sp-row-editor-cols' as string]: String(p.columns.length) } as CSSProperties}
    >
      {p.value.length > 0 ? (
        <>
          <div className="sp-row-editor__head" aria-hidden="true">
            {p.columns.map((c) => (
              <span key={c.key} className="sp-row-editor__title">
                {titleOf(c)}
              </span>
            ))}
            <span />
          </div>
          <ul className="sp-row-editor__list">
            {p.value.map((row, i) => (
              <li key={i} className="sp-row-editor__row" aria-label={titleAt(i)}>
                <div className="sp-row-editor__card-head">
                  <span className="sp-row-editor__card-title">{titleAt(i)}</span>
                </div>
                {p.columns.map((c) => {
                  const id = `${base}-${i}-${c.key}`;
                  const problem = p.problems?.[`${i}.${c.key}`];
                  return (
                    <div key={c.key} className="sp-row-editor__cell">
                      <Field label={titleOf(c)} for={id} error={problem} required={c.required}>
                        <Control
                          id={id}
                          spec={p.readOnly ? { ...c, readOnly: true } : c}
                          value={row?.[c.key]}
                          invalid={!!problem}
                          onChange={(v) => set(i, c.key, v)}
                        />
                      </Field>
                    </div>
                  );
                })}
                {!p.readOnly ? (
                  <div className="sp-row-editor__remove">
                    <IconButton icon="trash" size="sm" variant="ghost" label={`Remove ${titleAt(i)}`} onClick={() => remove(i)} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : p.empty ? (
        <div className="sp-row-editor__empty">{p.empty}</div>
      ) : null}
      {!p.readOnly && !full ? (
        <div className="sp-row-editor__foot">
          <button type="button" id={`${base}-add`} className="sp-btn sp-btn--sm" onClick={add}>
            <Icon name="plus" size="sm" />
            {p.add ?? 'Add'}
          </button>
        </div>
      ) : null}
    </div>
  );
});

// ---------- setting row ----------

export const SettingRow = def('sparrow.setting-row@1', (p) => {
  // The row's menu is also its context menu, read when it opens so it is the latest.
  const menuRef = useRef(p.menu);
  menuRef.current = p.menu;
  const context = useMemo(() => itemMenu(() => menuRef.current ?? []), []);
  const label = (
    <>
      {p.category ? <span className="sp-setting-row__category">{p.category}: </span> : null}
      {p.label}
    </>
  );
  return (
    <div
      className="sp-setting-row"
      data-part="setting-row"
      data-danger={p.danger ? '' : undefined}
      data-stack={p.stack ? '' : undefined}
      data-modified={p.modified ? '' : undefined}
      data-dim={p.dim ? '' : undefined}
      ref={p.menu?.length ? context : undefined}
    >
      <div className="sp-setting-row__text">
        <div className="sp-setting-row__head">
          {p.modified ? <span className="sp-setting-row__modified" role="img" aria-label="Modified" data-tip="Modified" /> : null}
          {p.for ? (
            <label className="sp-setting-row__label" htmlFor={p.for} id={labelIdOf(p.for)}>
              {label}
            </label>
          ) : (
            <span className="sp-setting-row__label">{label}</span>
          )}
          {p.marks ? <span className="sp-setting-row__marks">{p.marks}</span> : null}
          {p.menu && p.menu.length ? (
            <span className="sp-setting-row__menu">
              <Menu items={[...p.menu]} label={`${textOf(p.label) || 'Setting'} actions`} />
            </span>
          ) : null}
        </div>
        {p.description ? <span className="sp-setting-row__description">{p.description}</span> : null}
      </div>
      <div className="sp-setting-row__control">{p.children}</div>
      {p.meta ? <div className="sp-setting-row__meta">{p.meta}</div> : null}
    </div>
  );
});
