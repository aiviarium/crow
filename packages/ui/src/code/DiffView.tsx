// crow.diff-view@1 (one file's changes) and crow.diff-files@1 (a multi-file patch), drawn by the code stack's merge view.

import { Button, Icon, Segmented, usePhone } from "@crow/kit"
import { useEffect, useMemo, useRef, useState } from "react"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import type { DiffHandle } from "./cm/merge"
import { createDiffEditor } from "./cm/merge"
import {
  countChanges,
  type DiffLine,
  type DiffModel,
  type FileDiff,
  lineKey,
  modelOfFile,
  modelOfTexts,
  parsePatch,
  selectRange,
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
  /** The language of the code, by name or id. Default from the path's extension. */
  language?: string
  /** Unchanged lines kept around each change when diffing strings. Default 3. */
  context?: number
  /** Starts with the file folded to its header. */
  defaultCollapsed?: boolean
  /** Lines can be selected from their numbers; shift extends the selection. Removed lines only in `split`. */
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

/** Marks the selected lines on the sides of a drawn diff. */
function applyPicks(handle: DiffHandle | undefined, m: DiffModel | undefined, selected: readonly string[]) {
  const set = new Set(selected)
  const lines = (all: DiffLine[] | undefined) => (all ?? []).flatMap((l, i) => (set.has(lineKey(l)) ? [i + 1] : []))
  handle?.setPicked(lines(m?.originalLines), lines(m?.modifiedLines))
}

export const DiffView = part<DiffViewProps>("crow.diff-view@1", (props) => {
  ensureCrowStyles()
  const isPhone = usePhone()
  const model = useMemo(() => {
    const file = props.file ?? (props.patch !== undefined ? parsePatch(props.patch)[0] : undefined)
    if (file) return { path: pathOf(file), model: modelOfFile(file) }
    if (props.patch !== undefined) return { path: undefined, model: undefined }
    return { path: undefined, model: modelOfTexts(props.before ?? "", props.after ?? "") }
  }, [props.file, props.patch, props.before, props.after])
  const m = model.model

  const [mode, setMode] = useControllable<DiffMode>(props.mode, props.defaultMode ?? "unified", props.onModeChange)
  const split = mode === "split" && !isPhone
  const [collapsed, setCollapsed] = useState(!!props.defaultCollapsed)
  const [selected, setSelected] = useState<readonly string[]>([])
  const anchorRef = useRef<string | undefined>(undefined)
  const mountRef = useRef<HTMLDivElement | null>(null)
  const handleRef = useRef<DiffHandle | undefined>(undefined)
  const name = props.path ?? model.path ?? "Changes"
  const changed = !!m && m.added + m.removed > 0

  // The latest of what the editor's callbacks read.
  const live = useRef({ selected, m, props, split })
  live.current = { selected, m, props, split }
  const keys = useMemo(() => (m ? m.lines.map(lineKey) : []), [m])

  // New text starts with nothing selected. Reset during render, so the new lines don't draw with the old selection.
  const [shown, setShown] = useState(m)
  if (shown !== m) {
    setShown(m)
    setSelected([])
    anchorRef.current = undefined
  }

  const show = !!m && changed && (!collapsed || props.bare)
  // The diff is drawn when it is in view, and again for other text. The layout changes on the editor itself.
  useEffect(() => {
    const mount = mountRef.current
    if (!show || !m || !mount) return
    let gone = false
    let handle: DiffHandle | undefined
    const pick = (side: "a" | "b", line: number, extend: boolean) => {
      const cur = live.current
      const l = (side === "a" ? cur.m?.originalLines : cur.m?.modifiedLines)?.[line - 1]
      if (!l) return
      const key = lineKey(l)
      const sel = cur.selected
      const next =
        !extend && sel.length === 1 && sel[0] === key ? [] : selectRange(keys, extend ? anchorRef.current : undefined, key)
      if (!extend) anchorRef.current = next.length ? key : undefined
      setSelected(next)
      if (cur.props.onSelect) {
        const set = new Set(next)
        cur.props.onSelect((cur.m?.lines ?? []).filter((x) => set.has(lineKey(x))))
      }
    }
    void createDiffEditor(
      mount,
      {
        original: m.original,
        modified: m.modified,
        path: /\.[a-z0-9]+$/i.test(name) ? name : undefined,
        language: props.language,
        label: `Diff of ${name}`,
        sideBySide: live.current.split,
        context: m.gaps.length ? undefined : (props.context ?? 3),
      },
      { numbers: m.numbers, gaps: m.gaps, onPick: live.current.props.selectable ? pick : undefined },
    ).then((h) => {
      if (gone) return h.destroy()
      handle = h
      handleRef.current = h
      applyPicks(h, m, live.current.selected)
    })
    return () => {
      gone = true
      handle?.destroy()
      handleRef.current = undefined
    }
  }, [show, m, name, props.language, props.context, keys])

  useEffect(() => {
    handleRef.current?.setSideBySide(split)
  }, [split])

  useEffect(() => {
    applyPicks(handleRef.current, m, selected)
  }, [selected, m])

  const totals = useMemo(() => (m ? { added: m.added, removed: m.removed } : countChanges([])), [m])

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
        changed ? (
          <div className="cr-diffview__body" ref={mountRef} />
        ) : (
          <div className="cr-diffview__none">No changes</div>
        )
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
