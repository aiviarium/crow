// crow.code-editor@1: the code editor stack (CodeMirror 6) in a framed block with an optional bar.

import { type ReactNode, useEffect, useRef } from "react"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import type { EditorHandle as Editor } from "./cm/api"
import { openEditor } from "./cm/editor"
import { useControllable } from "./util"

export interface CodeEditorProps {
  /** The text, when the caller holds it. */
  value?: string
  /** The starting text when `value` isn't given. */
  defaultValue?: string
  /** After each change, with the whole text. */
  onChange?: (value: string) => void
  /** The language, by name or id: ts, tsx, js, rust, py, sh, go, json, css, yaml, toml... Anything unknown is plain. */
  language?: string
  /** The text can be selected and copied, not changed. */
  readOnly?: boolean
  /** Default true. */
  lineNumbers?: boolean
  /** In a bar above the code: a file name. No bar without a title or actions. */
  title?: string
  /** Buttons in the bar. */
  actions?: ReactNode
  /** The accessible name. Default the title, else "Code". */
  label?: string
  /** Spaces per indent. Default 2. */
  tabSize?: number
  placeholder?: string
  /** Past this height the code scrolls, as a CSS length. */
  maxHeight?: string
}

export const CodeEditor = part<CodeEditorProps>("crow.code-editor@1", (props) => {
  ensureCrowStyles()
  const [text, setText] = useControllable(props.value, props.defaultValue ?? "", props.onChange)
  const mountRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<Editor | undefined>(undefined)
  // What the editor is made with is the first render's; the effects below keep the rest in step.
  const first = useRef({ ...props, text })
  const setTextRef = useRef(setText)
  setTextRef.current = setText

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const o = first.current
    const editor = openEditor(mount, {
      value: o.text,
      label: o.label ?? o.title ?? "Code",
      language: o.language,
      path: undefined,
      readOnly: o.readOnly,
      grow: true,
      maxHeight: o.maxHeight,
      placeholder: o.placeholder,
      options: { lineNumbers: o.lineNumbers !== false, tabSize: o.tabSize ?? 2 },
      onChange: (v) => setTextRef.current(v),
    })
    editorRef.current = editor
    return () => {
      editor.destroy()
      editorRef.current = undefined
    }
  }, [])

  // A value from the caller replaces the editor's text; the editor's own changes are already in it.
  useEffect(() => {
    editorRef.current?.setValue(text)
  }, [text])
  useEffect(() => {
    editorRef.current?.setReadOnly(!!props.readOnly)
  }, [props.readOnly])
  useEffect(() => {
    if (props.language) editorRef.current?.setLanguage(props.language)
  }, [props.language])
  useEffect(() => {
    editorRef.current?.setOptions({ lineNumbers: props.lineNumbers !== false, tabSize: props.tabSize ?? 2 })
  }, [props.lineNumbers, props.tabSize])

  return (
    <div
      className="sp-code-block cr-code-editor"
      data-part="code-editor"
      data-language={props.language}
      data-readonly={props.readOnly ? "" : undefined}
      data-numbers={props.lineNumbers !== false ? "" : undefined}
    >
      {props.title || props.actions ? (
        <div className="sp-code-block__bar">
          <span className="sp-code-block__title">{props.title}</span>
          <span className="sp-code-block__actions">{props.actions}</span>
        </div>
      ) : null}
      <div className="cr-code-editor__mount" ref={mountRef} />
    </div>
  )
})
