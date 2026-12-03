/// <reference lib="dom" />
// Code blocks, a log viewer, a JSON tree and a block of text to copy.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Toggle } from '@base-ui/react/toggle';
import { cx } from './common.js';
import { copyText, useTreeControl } from './data.js';
import { def } from './def.js';
import { applyErrors, highlight, type CodeToken } from './highlight.js';
import { Icon, IconButton, toJson } from './kit.js';
import { PageHead } from './page-head.js';
import type { LogEntry } from './types.js';
import { useWindowed } from './virtual.js';

const synClass = (t: CodeToken) => [t.kind ? `sp-syn-${t.kind}` : undefined, t.error ? 'sp-syn-err' : undefined].filter(Boolean).join(' ') || undefined;

// ---------- code block ----------

export const CodeBlock = def('sparrow.code-block@1', (p) => {
  const first = p.startLine ?? 1;
  const lines = useMemo(() => {
    const tokens = highlight(p.code.replace(/\n$/, ''), p.language);
    const errors = (p.errors ?? []).map((e) => ({ ...e, line: e.line - first }));
    return errors.length ? applyErrors(tokens, errors) : tokens;
  }, [p.code, p.language, p.errors, first]);
  const messages = (n: number) => (p.errors ?? []).filter((e) => e.line === n && e.message);

  return (
    <div className="sp-code-block" data-part="code-block" data-language={p.language} data-wrap={p.wrap ? '' : undefined}>
      {!p.bare && (
        <div className="sp-code-block__bar">
          <span className="sp-code-block__title">{p.title ?? p.language ?? 'Code'}</span>
          <span className="sp-code-block__actions">
            {p.actions}
            {p.copy !== false && <IconButton icon="copy" size="sm" label="Copy code" onClick={() => void copyText(p.code)} />}
          </span>
        </div>
      )}
      <pre className="sp-code" tabIndex={0} aria-label={p.title ?? 'Code'} style={p.maxHeight ? { maxHeight: p.maxHeight } : undefined}>
        {lines.map((tokens, i) => (
          <Fragment key={i}>
            <span className={cx('sp-code__line', { 'sp-code__line--current': p.currentLine === first + i })}>
              {p.lineNumbers !== false && (
                <span className="sp-code__num" aria-hidden="true">
                  {first + i}
                </span>
              )}
              <span className="sp-code__text">
                {tokens.map((t, j) => (
                  <span key={j} className={synClass(t)}>
                    {t.text}
                  </span>
                ))}
              </span>
            </span>
            {messages(first + i).map((e, k) => (
              <span key={k} className="sp-code__error" role="note">
                <Icon name="circle-alert" size="sm" />
                {e.message}
              </span>
            ))}
          </Fragment>
        ))}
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
  const [wrap, setWrap] = useState(!!p.wrap);
  const [following, setFollowing] = useState(p.follow !== false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const windowedOn = !wrap && p.entries.length > LOG_WINDOW_FROM;
  const win = useWindowed(() => p.entries.length, { size: 20, on: () => windowedOn });

  const range = win.range();
  const shown = useMemo(() => p.entries.slice(range.start, range.end).map((entry, k) => ({ entry, n: range.start + k })), [p.entries, range.start, range.end]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    return win.attach(el);
  }, [win]);

  useEffect(() => {
    const body = bodyRef.current;
    if (p.entries.length === 0 || !following || !body) return;
    body.scrollTop = body.scrollHeight;
    win.onScroll();
  }, [p.entries.length, following, wrap, win]);

  const onScroll = () => {
    win.onScroll();
    const body = bodyRef.current;
    if (!body || p.follow === false) return;
    const near = body.scrollHeight - body.scrollTop - body.clientHeight <= 24;
    if (near !== following) setFollowing(near);
  };

  const jump = () => {
    setFollowing(true);
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  };

  const all = () => p.entries.map((e) => (p.timestamps && e.at !== undefined ? `${logTime(e.at)} ${e.text}` : e.text)).join('\n');

  const line = (entry: LogEntry, key: string | number): ReactNode => (
    <div key={key} className="sp-log__line" data-level={entry.level ?? 'info'}>
      {p.timestamps && entry.at !== undefined && <span className="sp-log__time">{logTime(entry.at)}</span>}
      {(entry.level === 'warn' || entry.level === 'error') && <span className="sp-log__level">{entry.level === 'warn' ? 'WARN' : 'ERROR'}</span>}
      <span className="sp-log__text">{entry.text}</span>
    </div>
  );

  return (
    <section className={cx('sp-log', { 'sp-log--bare': !!p.bare, 'sp-log--fill': !!p.fill })} data-part="log-viewer" data-wrap={wrap ? '' : undefined} data-following={following ? '' : undefined}>
      {p.fill && (
        <PageHead
          actions={[
            { label: wrap ? 'Stop wrapping lines' : 'Wrap lines', icon: 'wrap-text', primary: true, run: () => setWrap(!wrap) },
            ...(p.copy !== false ? [{ label: 'Copy the log', icon: 'copy', disabled: p.entries.length === 0, run: () => void copyText(all(), 'Log copied') }] : []),
          ]}
          label={`${p.label ?? 'Log'} actions`}
        >
          {p.actions}
        </PageHead>
      )}
      {!p.bare && !p.fill && (
        <header className="sp-log__head">
          <h3 className="sp-log__title">{p.title ?? 'Output'}</h3>
          <span className="sp-log__actions">
            {p.actions}
            <Toggle className="sp-btn sp-btn--sm sp-btn--ghost sp-log__wrap" pressed={wrap} onPressedChange={(on) => setWrap(on)}>
              <Icon name="wrap-text" size="sm" />
              Wrap
            </Toggle>
            {p.copy !== false && <IconButton icon="copy" size="sm" label="Copy the log" disabled={p.entries.length === 0} onClick={() => void copyText(all(), 'Log copied')} />}
          </span>
        </header>
      )}
      <div className="sp-log__stage">
        <div
          ref={bodyRef}
          className="sp-log__body"
          role="log"
          aria-live="off"
          aria-label={p.label ?? 'Log'}
          tabIndex={0}
          style={p.fill ? undefined : { height: p.height ?? '320px' }}
          onScroll={onScroll}
        >
          {p.entries.length > 0 ? (
            <>
              {range.before > 0 && <div aria-hidden="true" style={{ height: `${range.before}px` }} />}
              {shown.map((x) => line(x.entry, x.entry.id ?? x.n))}
              {range.after > 0 && <div aria-hidden="true" style={{ height: `${range.after}px` }} />}
            </>
          ) : (
            <div className="sp-log__empty">{p.empty ?? 'No output yet.'}</div>
          )}
        </div>
        {p.follow !== false && !following && p.entries.length > 0 && (
          <button type="button" className="sp-btn sp-btn--sm sp-log__jump" onClick={jump}>
            <Icon name="arrow-down" size="sm" />
            Latest
          </button>
        )}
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
  const nodes = useMemo(() => jsonNodes(p.value), [p.value]);
  const startOpen = useMemo(() => {
    const out: string[] = [];
    const walk = (ns: JsonNode[], depth: number) => {
      if (depth >= (p.open ?? 1)) return;
      for (const n of ns) {
        if (n.children) {
          out.push(n.id);
          walk(n.children, depth + 1);
        }
      }
    };
    walk(nodes, 1);
    return out;
  }, [nodes, p.open]);

  const ctl = useTreeControl({
    items: nodes,
    defaultExpanded: startOpen,
  });

  const attachTreeRef = useCallback(
    (el: HTMLDivElement | null) => {
      ctl.treeRef.current = el;
    },
    [ctl.treeRef],
  );

  const renderNodes = (list: JsonNode[], level: number): ReactNode =>
    list.map((n, idx) => {
      const hasChildren = n.children !== undefined;
      const isExpanded = hasChildren && ctl.expandedSet.has(n.id);
      const isHighlighted = ctl.activeId === n.id;
      const leaf = !hasChildren ? leafText(n.value) : undefined;
      return (
        <div
          key={n.id}
          className="sp-tree__item sp-json__item"
          role="treeitem"
          data-slot="tree-item"
          data-value={n.id}
          aria-level={level}
          aria-posinset={idx + 1}
          aria-setsize={list.length}
          aria-expanded={hasChildren ? (isExpanded ? 'true' : 'false') : undefined}
          data-highlighted={isHighlighted ? '' : undefined}
          data-expanded={isExpanded ? '' : undefined}
          tabIndex={isHighlighted ? 0 : -1}
          style={{ '--tree-level': level } as CSSProperties}
        >
          <div
            className="sp-tree__row sp-json__row"
            onClick={(e) => {
              ctl.setActiveId(n.id);
              e.currentTarget.closest<HTMLElement>('[data-slot="tree-item"]')?.focus({ preventScroll: true });
              if (hasChildren) ctl.toggleExpand(n.id, true, n.children?.length ?? 0);
            }}
          >
            {hasChildren ? (
              <span className="sp-tree__indicator sp-tree__caret" aria-hidden="true">
                <Icon name="chevron-right" size="sm" />
              </span>
            ) : (
              <span className="sp-tree__spacer" aria-hidden="true" />
            )}
            <span className="sp-json__key">
              {n.key}
              <span className="sp-syn-p">:</span>
            </span>
            {hasChildren ? (
              <span className="sp-json__summary">{summary(n.value as object)}</span>
            ) : (
              <span className={cx('sp-json__value', leaf?.kind && `sp-syn-${leaf.kind}`)}>{leaf?.text}</span>
            )}
          </div>
          {n.children && n.children.length > 0 && isExpanded && (
            <div className="sp-tree__group" role="group">
              {renderNodes(n.children, level + 1)}
            </div>
          )}
        </div>
      );
    });

  const leaf = !isBranch(p.value) ? leafText(p.value) : undefined;

  return (
    <div className="sp-json" data-part="json-view">
      {p.copy !== false && (
        <span className="sp-json__copy">
          <IconButton icon="copy" size="sm" label="Copy JSON" onClick={() => void copyText(toJson(p.value, 2))} />
        </span>
      )}
      {isBranch(p.value) ? (
        <div
          ref={attachTreeRef}
          className="sp-tree sp-json__tree"
          role="tree"
          data-part="tree"
          aria-label={p.label ?? 'JSON'}
          tabIndex={nodes.length === 0 ? 0 : -1}
          onKeyDown={ctl.onKeyDown}
        >
          {renderNodes(nodes, 1)}
        </div>
      ) : (
        <code className={cx('sp-json__value', leaf?.kind && `sp-syn-${leaf.kind}`)}>{leaf?.text}</code>
      )}
    </div>
  );
});

// ---------- copy block ----------

export const CopyBlock = def('sparrow.copy-block@1', (p) => {
  const [shown, setShown] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  const hidden = !!p.secret && !shown;

  return (
    <div className="sp-copy-block" data-part="copy-block" data-multiline={p.multiline ? '' : undefined}>
      {p.label && <span className="sp-copy-block__label">{p.label}</span>}
      <div className="sp-copy-block__box">
        <code className="sp-copy-block__text" aria-label={p.label} tabIndex={0}>
          {hidden ? '•'.repeat(Math.min(24, Math.max(8, p.text.length))) : p.text}
        </code>
        {p.secret && (
          <IconButton
            icon={shown ? 'eye-off' : 'eye'}
            size="sm"
            label={shown ? 'Hide' : 'Show'}
            onClick={() => {
              const next = !shown;
              setShown(next);
              clearTimeout(timerRef.current);
              // Shown text hides itself again after a minute.
              if (!next) return;
              timerRef.current = setTimeout(() => setShown(false), 60_000);
            }}
          />
        )}
        <IconButton icon="copy" size="sm" label={p.label ? `Copy ${p.label}` : 'Copy'} onClick={() => void copyText(p.text)} />
      </div>
    </div>
  );
});
