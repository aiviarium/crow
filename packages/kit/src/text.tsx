/// <reference lib="dom" />
// Text and code (docs/ui.md section 3): code blocks with colours, a log viewer for streams, a JSON tree and a
// block of text to copy.

import { For, Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Toggle } from '@ui-sdk/solid/toggle';
import { Tree as TreeRoot, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from '@ui-sdk/solid/tree';
import { copyText } from './data.js';
import { def } from './def.js';
import { applyErrors, highlight, type CodeToken } from './highlight.js';
import { Icon, IconButton, toJson } from './kit.js';
import type { LogEntry } from './types.js';
import { windowed } from './virtual.js';

const synClass = (t: CodeToken) => [t.kind ? `sp-syn-${t.kind}` : undefined, t.error ? 'sp-syn-err' : undefined].filter(Boolean).join(' ') || undefined;

// ---------- code block ----------

export const CodeBlock = def('sparrow.code-block@1', (p) => {
  const first = () => p.startLine ?? 1;
  const lines = createMemo(() => {
    const tokens = highlight(p.code.replace(/\n$/, ''), p.language);
    const errors = (p.errors ?? []).map((e) => ({ ...e, line: e.line - first() }));
    return errors.length ? applyErrors(tokens, errors) : tokens;
  });
  const messages = (n: number) => (p.errors ?? []).filter((e) => e.line === n && e.message);
  return (
    <div class="sp-code-block" data-part="code-block" data-language={p.language} data-wrap={p.wrap ? '' : undefined}>
      <Show when={!p.bare}>
        <div class="sp-code-block__bar">
          <span class="sp-code-block__title">{p.title ?? p.language ?? 'Code'}</span>
          <span class="sp-code-block__actions">
            {p.actions}
            <Show when={p.copy !== false}>
              <IconButton icon="copy" size="sm" label="Copy code" onClick={() => void copyText(p.code)} />
            </Show>
          </span>
        </div>
      </Show>
      <pre class="sp-code" tabindex="0" aria-label={p.title ?? 'Code'} style={p.maxHeight ? { 'max-height': p.maxHeight } : undefined}>
        <For each={lines()}>
          {(tokens, i) => (
            <>
              <span class={['sp-code__line', { 'sp-code__line--current': p.currentLine === first() + i() }]}>
                <Show when={p.lineNumbers !== false}>
                  <span class="sp-code__num" aria-hidden="true">
                    {first() + i()}
                  </span>
                </Show>
                <span class="sp-code__text">
                  <For each={tokens}>{(t) => <span class={synClass(t)}>{t.text}</span>}</For>
                </span>
              </span>
              <For each={messages(first() + i())}>
                {(e) => (
                  <span class="sp-code__error" role="note">
                    <Icon name="circle-alert" size="sm" />
                    {e.message}
                  </span>
                )}
              </For>
            </>
          )}
        </For>
      </pre>
    </div>
  );
});

// ---------- log viewer ----------

const two = (n: number) => String(n).padStart(2, '0');
/** A log line's time as the reader's time of day; text that is not a time is shown as it is. */
export function logTime(at: string | number | Date): string {
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return String(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** Past this many lines, a log that does not wrap draws only the lines in view. */
const LOG_WINDOW_FROM = 300;

export const LogViewer = def('sparrow.log-viewer@1', (p) => {
  const [wrap, setWrap] = createSignal(!!p.wrap);
  const [following, setFollowing] = createSignal(p.follow !== false);
  let body: HTMLDivElement | undefined;
  const windowedOn = () => !wrap() && p.entries.length > LOG_WINDOW_FROM;
  const win = windowed(() => p.entries.length, { size: 20, on: windowedOn });
  const shown = createMemo(() => {
    const r = win.range();
    return p.entries.slice(r.start, r.end).map((entry, k) => ({ entry, n: r.start + k }));
  });
  createEffect(
    () => [p.entries.length, following(), wrap()] as const,
    ([count, follow]) => {
      if (count === 0 || !follow || !body) return;
      body.scrollTop = body.scrollHeight;
      win.onScroll();
    },
  );
  const onScroll = () => {
    win.onScroll();
    if (!body || p.follow === false) return;
    const near = body.scrollHeight - body.scrollTop - body.clientHeight <= 24;
    if (near !== following()) setFollowing(near);
  };
  const jump = () => {
    setFollowing(true);
    if (body) body.scrollTop = body.scrollHeight;
  };
  const all = () => p.entries.map((e) => (p.timestamps && e.at !== undefined ? `${logTime(e.at)} ${e.text}` : e.text)).join('\n');
  const line = (entry: LogEntry): JSX.Element => (
    <div class="sp-log__line" data-level={entry.level ?? 'info'}>
      <Show when={p.timestamps && entry.at !== undefined}>
        <span class="sp-log__time">{logTime(entry.at!)}</span>
      </Show>
      <Show when={entry.level === 'warn' || entry.level === 'error'}>
        <span class="sp-log__level">{entry.level === 'warn' ? 'WARN' : 'ERROR'}</span>
      </Show>
      <span class="sp-log__text">{entry.text}</span>
    </div>
  );
  return (
    <section class={['sp-log', { 'sp-log--bare': !!p.bare }]} data-part="log-viewer" data-wrap={wrap() ? '' : undefined} data-following={following() ? '' : undefined}>
      <Show when={!p.bare}>
        <header class="sp-log__head">
          <h3 class="sp-log__title">{p.title ?? 'Output'}</h3>
          <span class="sp-log__actions">
            {p.actions}
            <Toggle class="sp-btn sp-btn--sm sp-btn--ghost sp-log__wrap" pressed={wrap()} onPressedChange={(on: boolean) => setWrap(on)}>
              <Icon name="wrap-text" size="sm" />
              Wrap
            </Toggle>
            <Show when={p.copy !== false}>
              <IconButton icon="copy" size="sm" label="Copy the log" disabled={p.entries.length === 0} onClick={() => void copyText(all(), 'Log copied')} />
            </Show>
          </span>
        </header>
      </Show>
      <div class="sp-log__stage">
        <div
          ref={(el: HTMLDivElement) => {
            body = el;
            win.attach(el);
          }}
          class="sp-log__body"
          role="log"
          aria-live="off"
          aria-label={p.label ?? 'Log'}
          tabindex="0"
          style={{ height: p.height ?? '320px' }}
          onScroll={onScroll}
        >
          <Show when={p.entries.length > 0} fallback={<div class="sp-log__empty">{p.empty ?? 'No output yet.'}</div>}>
            <Show when={win.range().before > 0}>
              <div aria-hidden="true" style={{ height: `${win.range().before}px` }} />
            </Show>
            <For each={shown()} keyed={(x: { entry: LogEntry; n: number }) => x.entry.id ?? x.n}>
              {(x) => line(x().entry)}
            </For>
            <Show when={win.range().after > 0}>
              <div aria-hidden="true" style={{ height: `${win.range().after}px` }} />
            </Show>
          </Show>
        </div>
        <Show when={p.follow !== false && !following() && p.entries.length > 0}>
          <button type="button" class="sp-btn sp-btn--sm sp-log__jump" onClick={jump}>
            <Icon name="arrow-down" size="sm" />
            Latest
          </button>
        </Show>
      </div>
    </section>
  );
});

// ---------- JSON view ----------

type JsonNode = { id: string; key: string; value: unknown; children?: JsonNode[] };

const isBranch = (v: unknown): v is object => typeof v === 'object' && v !== null && !(v instanceof Uint8Array) && !(v instanceof Date);

function jsonNodes(value: unknown, path = ''): JsonNode[] {
  if (!isBranch(value)) return [];
  const entries: [string, unknown][] = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value);
  return entries.map(([k, v]) => {
    const id = `${path}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`;
    return { id, key: k, value: v, children: isBranch(v) ? jsonNodes(v, id) : undefined };
  });
}

function leafText(v: unknown): { text: string; kind: 's' | 'n' | 'k' | undefined } {
  if (typeof v === 'string') return { text: JSON.stringify(v), kind: 's' };
  if (typeof v === 'number' || typeof v === 'bigint') return { text: String(v), kind: 'n' };
  if (typeof v === 'boolean' || v === null || v === undefined) return { text: String(v), kind: 'k' };
  return { text: toJson(v), kind: undefined };
}

const summary = (v: object) => (Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).length}}`);

export const JsonView = def('sparrow.json-view@1', (p) => {
  const nodes = createMemo(() => jsonNodes(p.value));
  const startOpen = () => {
    const out: string[] = [];
    const walk = (ns: JsonNode[], depth: number) => {
      if (depth >= (p.open ?? 1)) return;
      for (const n of ns) if (n.children) (out.push(n.id), walk(n.children, depth + 1));
    };
    walk(nodes(), 1);
    return out;
  };
  const [expanded, setExpanded] = createSignal<string[]>(startOpen());
  const items = createMemo(() => {
    const conv = (ns: JsonNode[]): { value: string; label: string; children?: unknown[] }[] =>
      ns.map((n) => ({ value: n.id, label: n.key, children: n.children && conv(n.children) }));
    return conv(nodes());
  });
  function Nodes(q: { nodes: JsonNode[] }): JSX.Element {
    return (
      <For each={q.nodes}>
        {(n) => (
          <TreeItem class="sp-tree__item sp-json__item" value={n.id} label={n.key} branch={n.children !== undefined}>
            <TreeItemLabel class="sp-tree__row sp-json__row">
              <Show when={n.children !== undefined} fallback={<span class="sp-tree__spacer" />}>
                <TreeItemIndicator class="sp-tree__indicator">
                  <Icon name="chevron-right" size="sm" />
                </TreeItemIndicator>
              </Show>
              <span class="sp-json__key">
                {n.key}
                <span class="sp-syn-p">:</span>
              </span>
              <Show
                when={n.children !== undefined}
                fallback={(() => {
                  const l = leafText(n.value);
                  return <span class={['sp-json__value', l.kind && `sp-syn-${l.kind}`]}>{l.text}</span>;
                })()}
              >
                <span class="sp-json__summary">{summary(n.value as object)}</span>
              </Show>
            </TreeItemLabel>
            <Show when={n.children?.length}>
              <TreeGroup class="sp-tree__group">
                <Nodes nodes={n.children!} />
              </TreeGroup>
            </Show>
          </TreeItem>
        )}
      </For>
    );
  }
  return (
    <div class="sp-json" data-part="json-view">
      <Show when={p.copy !== false}>
        <span class="sp-json__copy">
          <IconButton icon="copy" size="sm" label="Copy JSON" onClick={() => void copyText(toJson(p.value, 2))} />
        </span>
      </Show>
      <Show
        when={isBranch(p.value)}
        fallback={(() => {
          const l = leafText(p.value);
          return <code class={['sp-json__value', l.kind && `sp-syn-${l.kind}`]}>{l.text}</code>;
        })()}
      >
        <TreeRoot class="sp-tree sp-json__tree" aria-label={p.label ?? 'JSON'} items={items() as never} expanded={expanded()} onExpandedChange={(ids: string[]) => setExpanded(ids)}>
          <Nodes nodes={nodes()} />
        </TreeRoot>
      </Show>
    </div>
  );
});

// ---------- copy block ----------

export const CopyBlock = def('sparrow.copy-block@1', (p) => {
  const [shown, setShown] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const hidden = () => !!p.secret && !shown();
  return (
    <div class="sp-copy-block" data-part="copy-block" data-multiline={p.multiline ? '' : undefined}>
      <Show when={p.label}>
        <span class="sp-copy-block__label">{p.label}</span>
      </Show>
      <div class="sp-copy-block__box">
        <code class="sp-copy-block__text" aria-label={p.label} tabindex="0">
          {hidden() ? '•'.repeat(Math.min(24, Math.max(8, p.text.length))) : p.text}
        </code>
        <Show when={p.secret}>
          <IconButton
            icon={shown() ? 'eye-off' : 'eye'}
            size="sm"
            label={shown() ? 'Hide' : 'Show'}
            onClick={() => {
              setShown(!shown());
              clearTimeout(timer);
              // Shown text hides itself again after a minute.
              if (!shown()) return;
              timer = setTimeout(() => setShown(false), 60_000);
            }}
          />
        </Show>
        <IconButton icon="copy" size="sm" label={p.label ? `Copy ${p.label}` : 'Copy'} onClick={() => void copyText(p.text)} />
      </div>
    </div>
  );
});
