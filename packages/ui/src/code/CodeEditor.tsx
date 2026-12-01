// crow.code-editor@1: a small code editor. A plain textarea takes the typing, the caret, selection and the browser's
// undo; under it nothing shows, over it the kit's code block draws the same text highlighted, with line numbers and
// the caret's line marked. Tab and Shift+Tab indent, Enter keeps the indentation, Escape then Tab leaves the editor.

import { CodeBlock } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { indentEdit, lineAt, newlineEdit, type TextEdit } from "./indent"
import { controllable } from "./util"

export interface CodeEditorProps {
  /** The text, when the caller holds it. */
  value?: string
  /** The starting text when `value` isn't given. */
  defaultValue?: string
  /** After each change, with the whole text. */
  onChange?: (value: string) => void
  /** For the colours: ts, js, tsx, rust, py, sh, go, json, css, yaml, toml. Anything else is plain. */
  language?: string
  /** The text can be selected and copied, not changed. */
  readOnly?: boolean
  /** Default true. */
  lineNumbers?: boolean
  /** In a bar above the code: a file name. No bar without a title or actions. */
  title?: string
  /** Buttons in the bar. */
  actions?: JSX.Element
  /** The accessible name. Default the title, else "Code". */
  label?: string
  /** Spaces per indent. Default 2. */
  tabSize?: number
  placeholder?: string
  /** Past this height the code scrolls, as a CSS length. */
  maxHeight?: string
}

/**
 * Applies an edit through the browser's editing commands, so undo and redo keep it; where those are missing (tests,
 * old browsers) it sets the text and sends the input event itself.
 */
function applyEdit(ta: HTMLTextAreaElement, edit: TextEdit): void {
  ta.setSelectionRange(edit.from, edit.to)
  let done = false
  try {
    done = edit.insert
      ? document.execCommand("insertText", false, edit.insert)
      : edit.from === edit.to || document.execCommand("delete")
  } catch {
    done = false
  }
  if (!done) {
    ta.setRangeText(edit.insert, edit.from, edit.to, "end")
    ta.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: edit.insert }))
  }
  ta.setSelectionRange(edit.selStart, edit.selEnd)
}

export const CodeEditor = part<CodeEditorProps>("crow.code-editor@1", (props) => {
  ensureCrowStyles()
  const [text, setText] = controllable(
    () => props.value,
    () => props.defaultValue ?? "",
    () => props.onChange,
  )
  const [line, setLine] = createSignal(1)
  const [focused, setFocused] = createSignal(false)
  const digits = createMemo(() => String(text().split("\n").length).length)
  const unit = () => " ".repeat(props.tabSize ?? 2)
  let ta: HTMLTextAreaElement | undefined
  // Escape, then Tab, moves focus on instead of indenting, so the keyboard can leave the editor.
  let escaped = false

  // A value from the caller replaces the textarea's text; the textarea's own changes are already in it.
  createEffect(text, (v) => {
    if (ta && ta.value !== v) ta.value = v
  })

  const caret = () => {
    if (ta) setLine(lineAt(ta.value, ta.selectionDirection === "backward" ? ta.selectionStart : ta.selectionEnd))
  }
  const onInput = () => {
    if (!ta) return
    setText(ta.value)
    caret()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!ta || props.readOnly) return
    const wasEscaped = escaped
    escaped = e.key === "Escape"
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
    if (e.key === "Tab" && !wasEscaped) {
      e.preventDefault()
      const edit = indentEdit(ta.value, ta.selectionStart, ta.selectionEnd, unit(), e.shiftKey)
      if (edit) applyEdit(ta, edit)
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      applyEdit(ta, newlineEdit(ta.value, ta.selectionStart, ta.selectionEnd, unit()))
    }
  }

  return (
    <div
      class="sp-code-block cr-code-editor"
      data-part="code-editor"
      data-language={props.language}
      data-readonly={props.readOnly ? "" : undefined}
      data-numbers={props.lineNumbers !== false ? "" : undefined}
    >
      <Show when={props.title || props.actions}>
        <div class="sp-code-block__bar">
          <span class="sp-code-block__title">{props.title}</span>
          <span class="sp-code-block__actions">{props.actions}</span>
        </div>
      </Show>
      <div class="cr-code-editor__scroll" style={props.maxHeight ? { "max-height": props.maxHeight } : undefined}>
        <div class="cr-code-editor__stack" style={{ "--cr-digits": String(digits()) }}>
          <textarea
            ref={(el) => {
              ta = el
              el.value = untrack(text)
            }}
            class="cr-code-editor__input"
            aria-label={props.label ?? props.title ?? "Code"}
            placeholder={props.placeholder}
            readonly={props.readOnly}
            wrap="off"
            spellcheck={false}
            autocapitalize="off"
            autocomplete="off"
            autocorrect="off"
            onInput={onInput}
            onKeyDown={onKeyDown}
            onKeyUp={caret}
            onPointerUp={caret}
            onSelect={caret}
            onFocus={() => {
              setFocused(true)
              caret()
            }}
            onBlur={() => setFocused(false)}
          />
          <div class="cr-code-editor__view" aria-hidden="true" inert>
            <CodeBlock
              bare
              copy={false}
              code={`${text()}\n`}
              language={props.language}
              lineNumbers={props.lineNumbers !== false}
              currentLine={focused() && !props.readOnly ? line() : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  )
})
