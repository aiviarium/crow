// crow.diff-view@1: one file's changes, unified or side by side, with word-level marks on changed lines. Unchanged
// runs are folded and open on a tap when the view has the whole text; the file folds from its header; lines can be
// selected from their numbers (to comment on them). On a phone it is always unified and scrolls sideways.
// crow.diff-files@1 is a multi-file patch as a list of them.

import { Button, highlight, Icon, knownLanguage, phone, Segmented } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { createEffect, createMemo, createSignal, For, Match, Show, Switch } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import {
  countChanges,
  type DiffChunk,
  type DiffLine,
  type DiffSegment,
  diffLines,
  type FileDiff,
  foldLines,
  lineKey,
  parsePatch,
  patchChunks,
  type SplitRow,
  selectRange,
  toSplitRows,
} from "./diff"
import { controllable, pathOf } from "./util"

export type DiffMode = "unified" | "split"

export interface DiffViewProps {
  /** The old text. Use with `after`. */
  before?: string
  /** The new text. Use with `before`. */
  after?: string
  /** A unified patch, instead of `before` and `after`. Its first file is shown. */
  patch?: string
  /** A file parsed from a patch (parsePatch), instead of the above. */
  file?: FileDiff
  /** `unified` is one column; `split` puts old on the left and new on the right. Phones are always unified. */
  mode?: DiffMode
  /** The starting mode when `mode` isn't given. Default unified. */
  defaultMode?: DiffMode
  onModeChange?: (mode: DiffMode) => void
  /** Shows the Unified and Split switch in the header (not on a phone). Default true. */
  modeSwitch?: boolean
  /** The file's path in the header. Default the patch's path. */
  path?: string
  /** The language unchanged and whole-line changes are coloured as (the kit's highlighter). Default from the path's extension. */
  language?: string
  /** Unchanged lines kept around each change when diffing strings. Default 3. */
  context?: number
  /** Starts with the file folded to its header. */
  defaultCollapsed?: boolean
  /** Lines can be selected from their numbers; shift extends the selection. */
  selectable?: boolean
  /** The selected lines, in order, after each change of the selection. */
  onSelect?: (lines: DiffLine[]) => void
  /** Shows Accept (primary) and calls this. */
  onAccept?: () => void
  /** Shows Reject and calls this. */
  onReject?: () => void
  /** No header: the lines alone. */
  bare?: boolean
}

type Item =
  | { type: "gap"; gap: Extract<DiffChunk, { kind: "gap" }> }
  | { type: "line"; line: DiffLine }
  | { type: "pair"; row: SplitRow }

export const DiffView = part<DiffViewProps>("crow.diff-view@1", (props) => {
  ensureCrowStyles()
  const model = createMemo<{ path?: string; chunks: DiffChunk[] }>(() => {
    const file = props.file ?? (props.patch !== undefined ? parsePatch(props.patch)[0] : undefined)
    if (file) return { path: pathOf(file), chunks: patchChunks(file) }
    if (props.patch !== undefined) return { chunks: [] }
    return { chunks: foldLines(diffLines(props.before ?? "", props.after ?? ""), props.context ?? 3) }
  })
  const [mode, setMode] = controllable<DiffMode>(
    () => props.mode,
    () => props.defaultMode ?? "unified",
    () => props.onModeChange,
  )
  const split = () => mode() === "split" && !phone()
  const [collapsed, setCollapsed] = createSignal(!!props.defaultCollapsed)
  const [opened, setOpened] = createSignal<ReadonlySet<number>>(new Set())
  const [selected, setSelected] = createSignal<readonly string[]>([])
  let anchor: string | undefined
  // New text starts folded again, with nothing selected.
  createEffect(model, () => {
    setOpened(new Set<number>())
    setSelected([])
    anchor = undefined
  })

  const totals = createMemo(() =>
    countChanges([{ header: "", lines: model().chunks.flatMap((c) => (c.kind === "lines" ? c.lines : [])) }]),
  )
  // The lines in view, in order: folded gaps stay gaps, opened ones are their lines.
  const shown = createMemo(() => {
    const out: Array<{ gap: Extract<DiffChunk, { kind: "gap" }> } | DiffLine> = []
    for (const c of model().chunks) {
      if (c.kind === "lines") out.push(...c.lines)
      else if (c.lines && opened().has(c.id)) out.push(...c.lines)
      else if (c.count > 0 || c.header) out.push({ gap: c })
    }
    return out
  })
  const items = createMemo<Item[]>(() => {
    const out: Item[] = []
    let run: DiffLine[] = []
    const flushRun = () => {
      if (!run.length) return
      if (split()) for (const row of toSplitRows(run)) out.push({ type: "pair", row })
      else for (const line of run) out.push({ type: "line", line })
      run = []
    }
    for (const x of shown()) {
      if ("gap" in x) {
        flushRun()
        out.push({ type: "gap", gap: x.gap })
      } else run.push(x)
    }
    flushRun()
    return out
  })
  const keys = createMemo(() => shown().flatMap((x) => ("gap" in x ? [] : [lineKey(x)])))
  const isSelected = (line: DiffLine) => selected().includes(lineKey(line))

  const select = (line: DiffLine, extend: boolean) => {
    const key = lineKey(line)
    const cur = selected()
    const next = !extend && cur.length === 1 && cur[0] === key ? [] : selectRange(keys(), extend ? anchor : undefined, key)
    if (!extend) anchor = next.length ? key : undefined
    setSelected(next)
    if (props.onSelect) {
      const set = new Set(next)
      props.onSelect(shown().filter((x): x is DiffLine => !("gap" in x) && set.has(lineKey(x))))
    }
  }
  const open = (id: number) => setOpened(new Set([...opened(), id]))
  const name = () => props.path ?? model().path ?? "Changes"
  const language = createMemo(() => {
    const l = props.language ?? /\.([a-z0-9]+)$/i.exec(name())?.[1]
    return l && knownLanguage(l) ? l : undefined
  })
  const coloured = (text: string): JSX.Element => {
    const l = language()
    if (!l || !text) return text || " "
    return (
      <For each={highlight(text, l)[0] ?? []}>
        {(t) => (
          <Show when={t.kind} fallback={t.text}>
            {(k) => <span class={`sp-syn-${k()}`}>{t.text}</span>}
          </Show>
        )}
      </For>
    )
  }

  // Unified, a line is a row of cells; split, each side is one cell of the pair's row.
  const LineView = (p: { line?: DiffLine; side: "old" | "new"; role?: "row" | "cell" }): JSX.Element => {
    const cell = () => (p.role === "cell" ? undefined : "cell")
    return (
      <Show when={p.line} fallback={<div class="cr-diff__line" data-kind="empty" role="cell" />}>
        {(line) => (
          <div
            class="cr-diff__line"
            role={p.role ?? "row"}
            data-kind={line().kind}
            data-selected={isSelected(line()) ? "" : undefined}
          >
            <span class="cr-diff__num" role={cell()}>
              <Show when={props.selectable} fallback={numberOf(line(), p.side)}>
                <button
                  type="button"
                  class="cr-diff__pick"
                  aria-label={`Select line ${numberOf(line(), p.side)}`}
                  aria-pressed={isSelected(line()) ? "true" : "false"}
                  onClick={(e) => select(line(), e.shiftKey)}
                >
                  {numberOf(line(), p.side)}
                </button>
              </Show>
            </span>
            <span class="cr-diff__sign" aria-hidden="true">
              {line().kind === "add" ? "+" : line().kind === "del" ? "−" : ""}
            </span>
            <span class="cr-diff__text" role={cell()}>
              <Show when={signLabel(line())}>{(s) => <span class="sp-sr-only">{s()} </span>}</Show>
              <Show when={line().segments} fallback={coloured(line().text)}>
                <For each={line().segments}>{(seg) => <Words seg={seg} kind={line().kind} />}</For>
              </Show>
            </span>
          </div>
        )}
      </Show>
    )
  }

  return (
    <div
      class="cr-diffview"
      data-part="diff-view"
      data-mode={split() ? "split" : "unified"}
      data-collapsed={collapsed() ? "" : undefined}
    >
      <Show when={!props.bare}>
        <div class="cr-diffview__head">
          <button
            type="button"
            class="cr-diffview__toggle"
            aria-expanded={collapsed() ? "false" : "true"}
            onClick={() => setCollapsed(!collapsed())}
          >
            <Icon name={collapsed() ? "chevron-right" : "chevron-down"} size="sm" />
            <span class="cr-diffview__path">{name()}</span>
          </button>
          <span class="cr-diffview__count" data-kind="add">
            +{totals().added}
            <span class="sp-sr-only"> added</span>
          </span>
          <span class="cr-diffview__count" data-kind="del">
            −{totals().removed}
            <span class="sp-sr-only"> removed</span>
          </span>
          <span class="cr-diffview__actions">
            <Show when={props.modeSwitch !== false && !phone()}>
              <Segmented
                size="sm"
                label="Diff layout"
                value={mode()}
                onChange={(v) => setMode(v as DiffMode)}
                options={[
                  { value: "unified", label: "Unified" },
                  { value: "split", label: "Split" },
                ]}
              />
            </Show>
            <Show when={props.onReject}>
              <Button size="sm" onClick={() => props.onReject?.()}>
                Reject
              </Button>
            </Show>
            <Show when={props.onAccept}>
              <Button size="sm" variant="primary" onClick={() => props.onAccept?.()}>
                Accept
              </Button>
            </Show>
          </span>
        </div>
      </Show>
      <Show when={!collapsed() || props.bare}>
        <div class="cr-diffview__scroll">
          <div class="cr-diff" role="table" aria-label={`Diff of ${name()}`}>
            <Show when={items().length === 0}>
              {/* biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid */}
              <div class="cr-diff__gap" role="row">
                <span class="cr-diff__gap-cell" role="cell">
                  No changes
                </span>
              </div>
            </Show>
            <For each={items()}>
              {(item) => (
                <Switch>
                  <Match when={item.type === "gap" && item.gap}>
                    {(gap) => <Gap gap={gap()} onOpen={() => open(gap().id)} />}
                  </Match>
                  <Match when={item.type === "line" && item.line}>
                    {(line) => <LineView line={line()} side={line().kind === "del" ? "old" : "new"} />}
                  </Match>
                  <Match when={item.type === "pair" && item.row}>
                    {(row) => (
                      // biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid
                      <div class="cr-diff__pair" role="row">
                        <LineView line={row().left} side="old" role="cell" />
                        <LineView line={row().right} side="new" role="cell" />
                      </div>
                    )}
                  </Match>
                </Switch>
              )}
            </For>
          </div>
        </div>
      </Show>
    </div>
  )
})

function numberOf(line: DiffLine, side: "old" | "new"): number | undefined {
  return side === "old" ? (line.oldNo ?? line.newNo) : (line.newNo ?? line.oldNo)
}

function signLabel(line: DiffLine): string | undefined {
  return line.kind === "add" ? "added" : line.kind === "del" ? "removed" : undefined
}

function Gap(p: { gap: Extract<DiffChunk, { kind: "gap" }>; onOpen: () => void }): JSX.Element {
  const label = () => `${p.gap.count} unchanged line${p.gap.count === 1 ? "" : "s"}`
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid
    <div class="cr-diff__gap" role="row">
      <span class="cr-diff__gap-cell" role="cell">
        <Show when={p.gap.lines} fallback={<Show when={p.gap.count > 0}>{label()}</Show>}>
          <button type="button" class="cr-diff__unfold" onClick={() => p.onOpen()}>
            <Icon name="chevrons-up-down" size="sm" />
            {`Show ${label()}`}
          </button>
        </Show>
        <Show when={p.gap.header}>
          <span class="cr-diff__header">{p.gap.header}</span>
        </Show>
      </span>
    </div>
  )
}

function Words(p: { seg: DiffSegment; kind: DiffLine["kind"] }): JSX.Element {
  return (
    <Show when={p.seg.changed} fallback={p.seg.text}>
      {p.kind === "del" ? <del>{p.seg.text}</del> : <ins>{p.seg.text}</ins>}
    </Show>
  )
}

export interface DiffFilesProps {
  /** A unified patch of one or more files. */
  patch?: string
  /** Files parsed from a patch, instead of `patch`. */
  files?: FileDiff[]
  mode?: DiffMode
  defaultMode?: DiffMode
  onModeChange?: (mode: DiffMode) => void
  /** Files start folded to their headers. */
  defaultCollapsed?: boolean
  selectable?: boolean
  /** The selected lines of a file, by its path. */
  onSelect?: (path: string, lines: DiffLine[]) => void
}

/** A multi-file patch: the totals and the layout switch, then each file's diff, each folding on its own. */
export const DiffFiles = part<DiffFilesProps>("crow.diff-files@1", (props) => {
  ensureCrowStyles()
  const files = createMemo(() => props.files ?? parsePatch(props.patch ?? ""))
  const [mode, setMode] = controllable<DiffMode>(
    () => props.mode,
    () => props.defaultMode ?? "unified",
    () => props.onModeChange,
  )
  const totals = createMemo(() => countChanges(files().flatMap((f) => f.hunks)))
  return (
    <div class="cr-difffiles" data-part="diff-files">
      <div class="cr-difffiles__head">
        <span class="cr-difffiles__summary">
          {files().length} file{files().length === 1 ? "" : "s"}
        </span>
        <span class="cr-diffview__count" data-kind="add">
          +{totals().added}
          <span class="sp-sr-only"> added</span>
        </span>
        <span class="cr-diffview__count" data-kind="del">
          −{totals().removed}
          <span class="sp-sr-only"> removed</span>
        </span>
        <Show when={!phone()}>
          <span class="cr-diffview__actions">
            <Segmented
              size="sm"
              label="Diff layout"
              value={mode()}
              onChange={(v) => setMode(v as DiffMode)}
              options={[
                { value: "unified", label: "Unified" },
                { value: "split", label: "Split" },
              ]}
            />
          </span>
        </Show>
      </div>
      <For each={files()}>
        {(file) => (
          <DiffView
            file={file}
            mode={mode()}
            modeSwitch={false}
            defaultCollapsed={props.defaultCollapsed}
            selectable={props.selectable}
            onSelect={props.onSelect ? (lines) => props.onSelect?.(pathOf(file) ?? "", lines) : undefined}
          />
        )}
      </For>
    </div>
  )
})
