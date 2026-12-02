// crow.diff-view@1: one file's changes, unified or side by side, with word-level marks on changed lines. Unchanged
// runs are folded and open on a tap when the view has the whole text; the file folds from its header; lines can be
// selected from their numbers (to comment on them). On a phone it is always unified and scrolls sideways.
// crow.diff-files@1 is a multi-file patch as a list of them.

import { Button, highlight, Icon, knownLanguage, Segmented, usePhone } from "@crow/kit"
import { Fragment, type ReactNode, useMemo, useRef, useState } from "react"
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
import { pathOf, useControllable } from "./util"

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

function numberOf(line: DiffLine, side: "old" | "new"): number | undefined {
  return side === "old" ? (line.oldNo ?? line.newNo) : (line.newNo ?? line.oldNo)
}

function signLabel(line: DiffLine): string | undefined {
  return line.kind === "add" ? "added" : line.kind === "del" ? "removed" : undefined
}

function Gap(p: { gap: Extract<DiffChunk, { kind: "gap" }>; onOpen: () => void }): ReactNode {
  const label = `${p.gap.count} unchanged line${p.gap.count === 1 ? "" : "s"}`
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid
    <div className="cr-diff__gap" role="row">
      <span className="cr-diff__gap-cell" role="cell">
        {p.gap.lines ? (
          <button type="button" className="cr-diff__unfold" onClick={() => p.onOpen()}>
            <Icon name="chevrons-up-down" size="sm" />
            {`Show ${label}`}
          </button>
        ) : p.gap.count > 0 ? (
          label
        ) : null}
        {p.gap.header ? <span className="cr-diff__header">{p.gap.header}</span> : null}
      </span>
    </div>
  )
}

function Words(p: { seg: DiffSegment; kind: DiffLine["kind"] }): ReactNode {
  if (!p.seg.changed) return p.seg.text
  return p.kind === "del" ? <del>{p.seg.text}</del> : <ins>{p.seg.text}</ins>
}

function Coloured(p: { text: string; language?: string }): ReactNode {
  if (!p.language || !p.text) return p.text || " "
  const tokens = highlight(p.text, p.language)[0] ?? []
  // Tokens are stateless and fixed for a line's text, so their positions are their keys.
  return tokens.map((t, i) =>
    t.kind ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: see above
      <span key={i} className={`sp-syn-${t.kind}`}>
        {t.text}
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: see above
      <Fragment key={i}>{t.text}</Fragment>
    ),
  )
}

// A split row is named by its lines, which are unique within a diff.
function pairKey(row: SplitRow): string {
  return `${row.left ? lineKey(row.left) : ""}|${row.right ? lineKey(row.right) : ""}`
}

// Unified, a line is a row of cells; split, each side is one cell of the pair's row.
function LineView(p: {
  line?: DiffLine
  side: "old" | "new"
  role?: "row" | "cell"
  selected: boolean
  selectable?: boolean
  language?: string
  onSelect: (line: DiffLine, extend: boolean) => void
}): ReactNode {
  if (!p.line) return <div className="cr-diff__line" data-kind="empty" role="cell" />
  const line = p.line
  const cellRole = p.role === "cell" ? undefined : "cell"
  const num = numberOf(line, p.side)
  const sign = signLabel(line)
  return (
    <div className="cr-diff__line" role={p.role ?? "row"} data-kind={line.kind} data-selected={p.selected ? "" : undefined}>
      <span className="cr-diff__num" role={cellRole}>
        {p.selectable ? (
          <button
            type="button"
            className="cr-diff__pick"
            aria-label={`Select line ${num}`}
            aria-pressed={p.selected ? "true" : "false"}
            onClick={(e) => p.onSelect(line, e.shiftKey)}
          >
            {num}
          </button>
        ) : (
          num
        )}
      </span>
      <span className="cr-diff__sign" aria-hidden="true">
        {line.kind === "add" ? "+" : line.kind === "del" ? "−" : ""}
      </span>
      <span className="cr-diff__text" role={cellRole}>
        {sign ? <span className="sp-sr-only">{sign} </span> : null}
        {line.segments ? (
          line.segments.map((seg, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: word segments are stateless and fixed for a line's text
            <Words key={i} seg={seg} kind={line.kind} />
          ))
        ) : (
          <Coloured text={line.text} language={p.language} />
        )}
      </span>
    </div>
  )
}

export const DiffView = part<DiffViewProps>("crow.diff-view@1", (props) => {
  ensureCrowStyles()
  const isPhone = usePhone()
  const model = useMemo<{ path?: string; chunks: DiffChunk[] }>(() => {
    const file = props.file ?? (props.patch !== undefined ? parsePatch(props.patch)[0] : undefined)
    if (file) return { path: pathOf(file), chunks: patchChunks(file) }
    if (props.patch !== undefined) return { chunks: [] }
    return { chunks: foldLines(diffLines(props.before ?? "", props.after ?? ""), props.context ?? 3) }
  }, [props.file, props.patch, props.before, props.after, props.context])

  const [mode, setMode] = useControllable<DiffMode>(props.mode, props.defaultMode ?? "unified", props.onModeChange)
  const split = mode === "split" && !isPhone
  const [collapsed, setCollapsed] = useState(!!props.defaultCollapsed)
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set())
  const [selected, setSelected] = useState<readonly string[]>([])
  const anchorRef = useRef<string | undefined>(undefined)

  // New text starts folded again, with nothing selected. This is reset during render, not in an effect, so the new
  // lines never draw for a frame with the old text's selection and opened gaps.
  const [shownModel, setShownModel] = useState(model)
  if (shownModel !== model) {
    setShownModel(model)
    setOpened(new Set<number>())
    setSelected([])
    anchorRef.current = undefined
  }

  const totals = useMemo(
    () => countChanges([{ header: "", lines: model.chunks.flatMap((c) => (c.kind === "lines" ? c.lines : [])) }]),
    [model],
  )
  // The lines in view, in order: folded gaps stay gaps, opened ones are their lines.
  const shown = useMemo(() => {
    const out: Array<{ gap: Extract<DiffChunk, { kind: "gap" }> } | DiffLine> = []
    for (const c of model.chunks) {
      if (c.kind === "lines") out.push(...c.lines)
      else if (c.lines && opened.has(c.id)) out.push(...c.lines)
      else if (c.count > 0 || c.header) out.push({ gap: c })
    }
    return out
  }, [model, opened])

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    let run: DiffLine[] = []
    const flushRun = () => {
      if (!run.length) return
      if (split) for (const row of toSplitRows(run)) out.push({ type: "pair", row })
      else for (const line of run) out.push({ type: "line", line })
      run = []
    }
    for (const x of shown) {
      if ("gap" in x) {
        flushRun()
        out.push({ type: "gap", gap: x.gap })
      } else run.push(x)
    }
    flushRun()
    return out
  }, [shown, split])

  const keys = useMemo(() => shown.flatMap((x) => ("gap" in x ? [] : [lineKey(x)])), [shown])
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const isSelected = (line?: DiffLine) => (line ? selectedSet.has(lineKey(line)) : false)

  const select = (line: DiffLine, extend: boolean) => {
    const key = lineKey(line)
    const next =
      !extend && selected.length === 1 && selected[0] === key
        ? []
        : selectRange(keys, extend ? anchorRef.current : undefined, key)
    if (!extend) anchorRef.current = next.length ? key : undefined
    setSelected(next)
    if (props.onSelect) {
      const set = new Set(next)
      props.onSelect(shown.filter((x): x is DiffLine => !("gap" in x) && set.has(lineKey(x))))
    }
  }
  const open = (id: number) => setOpened((prev) => new Set([...prev, id]))
  const name = props.path ?? model.path ?? "Changes"
  const language = useMemo(() => {
    const l = props.language ?? /\.([a-z0-9]+)$/i.exec(name)?.[1]
    return l && knownLanguage(l) ? l : undefined
  }, [props.language, name])

  return (
    <div
      className="cr-diffview"
      data-part="diff-view"
      data-mode={split ? "split" : "unified"}
      data-collapsed={collapsed ? "" : undefined}
    >
      {!props.bare ? (
        <div className="cr-diffview__head">
          <button
            type="button"
            className="cr-diffview__toggle"
            aria-expanded={collapsed ? "false" : "true"}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name={collapsed ? "chevron-right" : "chevron-down"} size="sm" />
            <span className="cr-diffview__path">{name}</span>
          </button>
          <span className="cr-diffview__count" data-kind="add">
            +{totals.added}
            <span className="sp-sr-only"> added</span>
          </span>
          <span className="cr-diffview__count" data-kind="del">
            −{totals.removed}
            <span className="sp-sr-only"> removed</span>
          </span>
          <span className="cr-diffview__actions">
            {props.modeSwitch !== false && !isPhone ? (
              <Segmented
                size="sm"
                label="Diff layout"
                value={mode}
                onChange={(v) => setMode(v as DiffMode)}
                options={[
                  { value: "unified", label: "Unified" },
                  { value: "split", label: "Split" },
                ]}
              />
            ) : null}
            {props.onReject ? (
              <Button size="sm" onClick={() => props.onReject?.()}>
                Reject
              </Button>
            ) : null}
            {props.onAccept ? (
              <Button size="sm" variant="primary" onClick={() => props.onAccept?.()}>
                Accept
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
      {!collapsed || props.bare ? (
        <div className="cr-diffview__scroll">
          <div className="cr-diff" role="table" aria-label={`Diff of ${name}`}>
            {items.length === 0 ? (
              // biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid
              <div className="cr-diff__gap" role="row">
                <span className="cr-diff__gap-cell" role="cell">
                  No changes
                </span>
              </div>
            ) : null}
            {items.map((item) => {
              if (item.type === "gap") {
                return <Gap key={`g-${item.gap.id}`} gap={item.gap} onOpen={() => open(item.gap.id)} />
              }
              if (item.type === "line") {
                return (
                  <LineView
                    key={`l-${lineKey(item.line)}`}
                    line={item.line}
                    side={item.line.kind === "del" ? "old" : "new"}
                    selected={isSelected(item.line)}
                    selectable={props.selectable}
                    language={language}
                    onSelect={select}
                  />
                )
              }
              return (
                // biome-ignore lint/a11y/useFocusableInteractive: a row of a read-only table, not of a grid
                <div key={`p-${pairKey(item.row)}`} className="cr-diff__pair" role="row">
                  <LineView
                    line={item.row.left}
                    side="old"
                    role="cell"
                    selected={isSelected(item.row.left)}
                    selectable={props.selectable}
                    language={language}
                    onSelect={select}
                  />
                  <LineView
                    line={item.row.right}
                    side="new"
                    role="cell"
                    selected={isSelected(item.row.right)}
                    selectable={props.selectable}
                    language={language}
                    onSelect={select}
                  />
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
})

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
  const isPhone = usePhone()
  const files = useMemo(() => props.files ?? parsePatch(props.patch ?? ""), [props.files, props.patch])
  const [mode, setMode] = useControllable<DiffMode>(props.mode, props.defaultMode ?? "unified", props.onModeChange)
  const totals = useMemo(() => countChanges(files.flatMap((f) => f.hunks)), [files])
  return (
    <div className="cr-difffiles" data-part="diff-files">
      <div className="cr-difffiles__head">
        <span className="cr-difffiles__summary">
          {files.length} file{files.length === 1 ? "" : "s"}
        </span>
        <span className="cr-diffview__count" data-kind="add">
          +{totals.added}
          <span className="sp-sr-only"> added</span>
        </span>
        <span className="cr-diffview__count" data-kind="del">
          −{totals.removed}
          <span className="sp-sr-only"> removed</span>
        </span>
        {!isPhone ? (
          <span className="cr-diffview__actions">
            <Segmented
              size="sm"
              label="Diff layout"
              value={mode}
              onChange={(v) => setMode(v as DiffMode)}
              options={[
                { value: "unified", label: "Unified" },
                { value: "split", label: "Split" },
              ]}
            />
          </span>
        ) : null}
      </div>
      {files.map((file, i) => (
        <DiffView
          key={pathOf(file) ?? i}
          file={file}
          mode={mode}
          modeSwitch={false}
          defaultCollapsed={props.defaultCollapsed}
          selectable={props.selectable}
          onSelect={props.onSelect ? (lines) => props.onSelect?.(pathOf(file) ?? "", lines) : undefined}
        />
      ))}
    </div>
  )
})
