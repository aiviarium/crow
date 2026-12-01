/// <reference lib="dom" />
// Forms (spec/ui.md sections 3 and 4): a form from a struct type's annotations, an editor for a list of rows
// (environment variables, ports), and a settings row.

import { For, Show, createMemo, createUniqueId } from 'solid-js';
import { def } from './def.js';
import { fieldsFor, startValues, structValue, titleOf, withChoices, type FieldSpec } from './fields.js';
import { Control, Field, Form, Icon, IconButton, labelIdOf, textOf } from './kit.js';

// ---------- schema form ----------

export const SchemaForm = def('sparrow.schema-form@1', (p) => {
  const fields = createMemo<FieldSpec[]>(() => {
    const out = fieldsFor(p.facet, p.type, { prefix: p.prefix });
    return p.choices ? withChoices(out, p.choices) : out;
  });
  return (
    <Form
      fields={fields()}
      value={p.value}
      problems={p.problems}
      submit={p.submit}
      actions={p.actions}
      onChange={(v) => p.onChange?.(structValue(fields(), v))}
      onSubmit={p.onSubmit ? (v) => p.onSubmit!(structValue(fields(), v)) : undefined}
    />
  );
});

// ---------- row editor ----------

export const RowEditor = def('sparrow.row-editor@1', (p) => {
  const base = createUniqueId();
  const indices = createMemo(() => p.value.map((_, i) => i));
  const titleAt = (i: number) => {
    const row = p.value[i] ?? {};
    if (p.title) return p.title(row, i);
    const first = p.columns[0];
    const v = first ? row[first.key] : undefined;
    return v !== undefined && v !== '' && typeof v !== 'object' ? textOf(v) : `Row ${i + 1}`;
  };
  const set = (i: number, key: string, v: unknown) => p.onChange(p.value.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  const remove = (i: number) => {
    p.onChange(p.value.filter((_, j) => j !== i));
    // Focus goes to the row that took its place, or the add button.
    queueMicrotask(() => {
      const next = document.getElementById(`${base}-${Math.min(i, p.value.length - 1)}-${p.columns[0]?.key}`) ?? document.getElementById(`${base}-add`);
      next?.focus();
    });
  };
  const add = () => {
    const n = p.value.length;
    p.onChange([...p.value, p.newRow ? p.newRow() : startValues(p.columns)]);
    queueMicrotask(() => document.getElementById(`${base}-${n}-${p.columns[0]?.key}`)?.focus());
  };
  const full = () => p.max !== undefined && p.value.length >= p.max;
  return (
    <div class="sp-row-editor" data-part="row-editor" role="group" aria-label={p.label} style={{ '--sp-row-editor-cols': String(p.columns.length) }}>
      <Show when={p.value.length > 0} fallback={<Show when={p.empty}><div class="sp-row-editor__empty">{p.empty}</div></Show>}>
        <div class="sp-row-editor__head" aria-hidden="true">
          <For each={p.columns}>{(c) => <span class="sp-row-editor__title">{titleOf(c)}</span>}</For>
          <span />
        </div>
        <ul class="sp-row-editor__list">
          <For each={indices()}>
            {(i) => (
              <li class="sp-row-editor__row" aria-label={titleAt(i)}>
                <div class="sp-row-editor__card-head">
                  <span class="sp-row-editor__card-title">{titleAt(i)}</span>
                </div>
                <For each={p.columns}>
                  {(c) => {
                    const id = `${base}-${i}-${c.key}`;
                    const problem = () => p.problems?.[`${i}.${c.key}`];
                    return (
                      <div class="sp-row-editor__cell">
                        <Field label={titleOf(c)} for={id} error={problem()} required={c.required}>
                          <Control id={id} spec={p.readOnly ? { ...c, readOnly: true } : c} value={p.value[i]?.[c.key]} invalid={!!problem()} onChange={(v) => set(i, c.key, v)} />
                        </Field>
                      </div>
                    );
                  }}
                </For>
                <Show when={!p.readOnly}>
                  <div class="sp-row-editor__remove">
                    <IconButton icon="trash" size="sm" variant="ghost" label={`Remove ${titleAt(i)}`} onClick={() => remove(i)} />
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={!p.readOnly && !full()}>
        <div class="sp-row-editor__foot">
          <button type="button" id={`${base}-add`} class="sp-btn sp-btn--sm" onClick={add}>
            <Icon name="plus" size="sm" />
            {p.add ?? 'Add'}
          </button>
        </div>
      </Show>
    </div>
  );
});

// ---------- setting row ----------

export const SettingRow = def('sparrow.setting-row@1', (p) => (
  <div class="sp-setting-row" data-part="setting-row" data-danger={p.danger ? '' : undefined}>
    <div class="sp-setting-row__text">
      <Show when={p.for} fallback={<span class="sp-setting-row__label">{p.label}</span>}>
        <label class="sp-setting-row__label" for={p.for} id={labelIdOf(p.for!)}>
          {p.label}
        </label>
      </Show>
      <Show when={p.description}>
        <span class="sp-setting-row__description">{p.description}</span>
      </Show>
    </div>
    <div class="sp-setting-row__control">{p.children}</div>
  </div>
));
