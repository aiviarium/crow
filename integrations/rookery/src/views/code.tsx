// A code editor in a view: it draws the kit's text area at once, then swaps in Monaco when the code module has
// loaded. Where Monaco can't load, the text area stays, so the text can always be read and changed. Right-click,
// long-press and the menu key open the kit's context menu, not Monaco's.

import { CodeBlock, ContextMenu, TextArea } from "@crow/kit"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import type { CodeMenuItem, CodeModule, DiffEditor, CodeEditor as Editor } from "../code/api"
import type { Ctx } from "./common"

export interface CodeEditorProps {
  ctx: Ctx
  /** The text. A new value replaces what is shown, unless it is the last one this editor reported. */
  value: string
  onChange?: (value: string) => void
  /** Ctrl/Cmd+S. */
  onSave?: (value: string) => void
  /** The accessible name. */
  label: string
  /** The file's path on its host, or just its name: the language comes from the extension. */
  path?: string
  /** A language id, when the path doesn't say. */
  language?: string
  readOnly?: boolean
  /** Monaco's own options over the defaults. */
  options?: Record<string, unknown>
  /** Code shown, not edited: read-only and quiet. */
  view?: boolean
  /** Sizes it to its text, up to this many pixels. */
  maxHeight?: number
  /** No frame of its own: it fills the surface it is on, which draws the edge. */
  bare?: boolean
  /** Called once Monaco's editor is drawn, which is when its services (and so language servers) are there. */
  onReady?: (editor: Editor) => void
}

export function CodeEditor(p: CodeEditorProps): ReactNode {
  // Made again for another file, language or presentation: Monaco's models are by path, so a kept editor would go on
  // showing the old file.
  return <CodeEditorView key={JSON.stringify([p.path, p.language, p.view, p.maxHeight])} {...p} />
}

function CodeEditorView(p: CodeEditorProps): ReactNode {
  const [editor, setEditor] = useState<Editor | undefined>()
  const [failed, setFailed] = useState(false)
  const [items, setItems] = useState<CodeMenuItem[]>([])
  // The value this editor last showed or reported, so a value that is only our own change echoed back is left alone.
  const shownRef = useRef(p.value)
  const mountRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<Editor | undefined>(undefined)
  const onChangeRef = useRef(p.onChange)
  onChangeRef.current = p.onChange
  const onSaveRef = useRef(p.onSave)
  onSaveRef.current = p.onSave
  const onReadyRef = useRef(p.onReady)
  onReadyRef.current = p.onReady
  // The module's loader as the editor is made: another ctx is no reason to make it again.
  const loader = useEffectEvent(() => p.ctx.code)
  // What the editor is made with: the latest props when it is made; the effects below keep the value, readOnly and
  // options up to date after.
  const make = useEffectEvent((m: CodeModule, at: HTMLElement) =>
    m.createEditor(at, {
      value: shownRef.current,
      label: p.label,
      path: p.path,
      language: p.language,
      readOnly: p.readOnly,
      options: p.options,
      view: p.view,
      maxHeight: p.maxHeight,
      onChange: (v) => {
        shownRef.current = v
        onChangeRef.current?.(v)
      },
      onSave: (v) => onSaveRef.current?.(v),
    }),
  )

  useEffect(() => {
    const load = loader()
    const at = mountRef.current
    if (!load || !at) {
      setFailed(true)
      return
    }
    let gone = false
    load()
      .then((m) => make(m, at))
      .then((e) => {
        if (gone) return e.destroy()
        editorRef.current = e
        setEditor(() => e)
        onReadyRef.current?.(e)
      })
      .catch(() => {
        if (!gone) setFailed(true)
      })
    // The menu is made as it opens: what Cut, Paste and the language's actions can do depends on the caret.
    const onMenu = () => setItems(editorRef.current?.menu() ?? [])
    at.addEventListener("contextmenu", onMenu, true)
    return () => {
      gone = true
      at.removeEventListener("contextmenu", onMenu, true)
      editorRef.current?.destroy()
      editorRef.current = undefined
    }
  }, [])

  useEffect(() => {
    if (!editor || p.value === shownRef.current) return
    shownRef.current = p.value
    editor.setValue(p.value)
  }, [editor, p.value])

  useEffect(() => {
    if (editor && p.options) editor.setOptions(p.options)
  }, [editor, p.options])

  const readOnly = !!p.readOnly
  useEffect(() => {
    editor?.setReadOnly(readOnly)
  }, [editor, readOnly])

  return (
    <div
      className="rk-code"
      data-code={editor ? "ready" : failed ? "plain" : "loading"}
      data-fit={p.maxHeight ? "" : undefined}
      data-bare={p.bare ? "" : undefined}
    >
      <ContextMenu items={items} label="Editor actions">
        <div className="rk-code__mount" ref={mountRef} />
      </ContextMenu>
      {!editor ? (
        <TextArea
          label={p.label}
          readOnly={p.readOnly || !failed}
          value={p.value}
          onChange={(v) => {
            shownRef.current = v
            p.onChange?.(v)
          }}
        />
      ) : null}
    </div>
  )
}

export interface CodeDiffProps {
  ctx: Ctx
  /** The text before and after. New ones replace what is shown. */
  original: string
  modified: string
  /** The accessible name. */
  label: string
  /** The file's path or name: the language comes from its extension. */
  path?: string
  language?: string
  /** Side by side (default) or inline. */
  sideBySide?: boolean
  /** Sizes it to its text, up to this many pixels. */
  maxHeight?: number
}

/**
 * A diff of two texts in Monaco, read-only. Where Monaco can't load, the changed text is shown without the
 * comparison, so the code can still be read. Right-click, long-press and the menu key open the kit's menu.
 */
export function CodeDiff(p: CodeDiffProps): ReactNode {
  // Made again for another file's language or size; the sides and the layout change in place.
  return <CodeDiffView key={JSON.stringify([p.path, p.language, p.maxHeight])} {...p} />
}

function CodeDiffView(p: CodeDiffProps): ReactNode {
  const [editor, setEditor] = useState<DiffEditor | undefined>()
  const [failed, setFailed] = useState(false)
  const [items, setItems] = useState<CodeMenuItem[]>([])
  const mountRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<DiffEditor | undefined>(undefined)
  // The module's loader as the editor is made: another ctx is no reason to make it again.
  const loader = useEffectEvent(() => p.ctx.code)
  // Made with the latest props; the effects below keep the sides and the layout up to date after.
  const make = useEffectEvent((m: CodeModule, at: HTMLElement) =>
    m.createDiffEditor(at, {
      original: p.original,
      modified: p.modified,
      label: p.label,
      path: p.path,
      language: p.language,
      sideBySide: p.sideBySide,
      maxHeight: p.maxHeight,
    }),
  )

  useEffect(() => {
    const load = loader()
    const at = mountRef.current
    if (!load || !at) {
      setFailed(true)
      return
    }
    let gone = false
    load()
      .then((m) => make(m, at))
      .then((e) => {
        if (gone) return e.destroy()
        editorRef.current = e
        setEditor(() => e)
      })
      .catch(() => {
        if (!gone) setFailed(true)
      })
    const onMenu = () => setItems(editorRef.current?.menu() ?? [])
    at.addEventListener("contextmenu", onMenu, true)
    return () => {
      gone = true
      at.removeEventListener("contextmenu", onMenu, true)
      editorRef.current?.destroy()
      editorRef.current = undefined
    }
  }, [])

  useEffect(() => {
    editor?.setSides(p.original, p.modified)
  }, [editor, p.original, p.modified])

  useEffect(() => {
    editor?.setSideBySide(p.sideBySide ?? true)
  }, [editor, p.sideBySide])

  return (
    <div
      className="rk-code"
      data-code={editor ? "ready" : failed ? "plain" : "loading"}
      data-diff=""
      data-fit={p.maxHeight ? "" : undefined}
    >
      <ContextMenu items={items} label="Diff actions">
        <div className="rk-code__mount" ref={mountRef} />
      </ContextMenu>
      {!editor ? (
        <CodeBlock
          code={p.modified}
          language={p.language}
          title={p.path?.split("/").pop()}
          maxHeight={p.maxHeight ? `${p.maxHeight}px` : undefined}
        />
      ) : null}
    </div>
  )
}
