// crow.composer@1: the AI input. An editable field with `/`, `@` and `$` trigger menus, attachments, model, mode and
// effort pickers, dictation and send or stop. It does no network or microphone work.
//
// Picked commands, mentions and skills are chips inside the text: atomic (one backspace removes one, the caret never
// enters it) and reported in `value` as chip segments between text segments. The trigger menus are ui-sdk's trigger
// menu, connected to the contenteditable through an editor adapter (adapter.ts).

import { Avatar, Chip, Icon, IconButton, Kbd, phone, RadioGroup, Sheet, StatusDot } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import {
  type TextRange,
  type TokenInsert,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuItem,
  TriggerMenuList,
  type TriggerMenuSelectDetails,
} from "@ui-sdk/solid/trigger-menu"
import { createEffect, createMemo, createSignal, createUniqueId, For, onSettled, Show, untrack } from "solid-js"
import { ComposerChoice, type ComposerOption, EFFORTS, EffortBars, type EffortLevel, EffortMenu } from "../chat/EffortMenu"
import { Dictation, type DictationState, joinDictated, useDictation } from "../dictation"
import { DICTATION_KEY } from "../dictation/logic"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { type ComposerEditor, createComposerEditor } from "./adapter"
import { kitArt } from "./art"
import {
  type ComposerChip,
  type ComposerValue,
  caretFlat,
  chipToDelete,
  cleanPlainText,
  createHistory,
  flatEdit,
  flatOfSegments,
  insertTextAtSelection,
  isBlank,
  isCanonical,
  keepOutOfChips,
  normalizeSegments,
  readSegments,
  renderChip,
  renderSegments,
  replaceFlat,
  sameSegments,
  segmentsToText,
  selectFlat,
} from "./editor"
import { filterItems, findTrigger, type Match, type TriggerChar, tabsOf, triggerRule } from "./triggers"
import { createControllable } from "./util"

export interface ComposerItem {
  /** Stable id. */
  id: string
  /** The name that is matched and inserted, without the trigger character: `review`, `useTasks.ts`. */
  label: string
  /** One line of detail shown under the label. */
  description?: string
  /** A Lucide icon name: the mark in the menu row, and the type icon on a picked reference. */
  icon?: string
  /** Right-aligned meta in the row: `Ctrl R`, `File`, `Team`. */
  meta?: string
  /** Tab the item belongs to in the menu: `Workspace`, `Files`, `People`. Items without one appear only under All. */
  group?: string
  /** For `@` items: `person` shows initials. Everything else is a reference. */
  kind?: "person" | "doc" | "file" | "folder"
  /** Extra words that match the query. */
  keywords?: string
}

export interface ComposerAttachment {
  id: string
  /** File name shown on the chip. */
  name: string
  /** A Lucide icon name for the type. Default `file`. */
  icon?: string
  /** `image` with a `preview` draws a thumbnail in place of the chip. Default `file`. */
  kind?: "image" | "file"
  /** Image only: the URL or object URL of the thumbnail. */
  preview?: string
}

export interface ComposerSubmit {
  /** What was written: text and picked chips, in order. */
  value: ComposerValue
  /** The same as plain text, with each chip as its trigger and name (`/review`). */
  text: string
  attachments: ComposerAttachment[]
}

export interface ComposerProps {
  /** What is written, as text and chips in order. Controlled when set. */
  value?: ComposerValue
  /** The starting value when uncontrolled. */
  defaultValue?: ComposerValue
  /** Called on every change, including picks and removed chips, with the whole value. */
  onValueChange?: (value: ComposerValue) => void
  /** Called when the person sends (Enter without Shift, or the send button). An uncontrolled composer clears itself. */
  onSubmit?: (submit: ComposerSubmit) => void
  /** Placeholder text. Default "Ask anything…". */
  placeholder?: string
  /** A notice about the input on the composer's top edge: a rate limit, a lost connection. */
  notice?: JSX.Element
  /** `/` commands, run now. They start a line. */
  commands?: ComposerItem[]
  /** `@` context: files, docs and people. */
  mentions?: ComposerItem[]
  /** `$` skills: saved procedures. */
  skills?: ComposerItem[]
  /** Called when an item is picked from a trigger menu. */
  onPick?: (pick: { trigger: TriggerChar; item: ComposerItem }) => void
  /** Called as the text after a trigger changes, so items can be looked up (`@` search); `null` when there is none. */
  onQuery?: (q: { trigger: TriggerChar; query: string } | null) => void
  /** Attachments above the text: chips, and thumbnails for images with a `preview`. */
  attachments?: ComposerAttachment[]
  /** The plus button. Hidden when not set. */
  onAttach?: () => void
  /** The remove button on an attachment. */
  onRemoveAttachment?: (id: string) => void
  /** Files pasted or dropped into the composer, such as a screenshot. Without it, a paste keeps only its text. */
  onAttachFiles?: (files: File[]) => void
  /** Model choices. Hidden when not set. */
  models?: ComposerOption[]
  model?: string
  onModelChange?: (id: string) => void
  /** Mode choices (such as Ask, Plan, Edit). Hidden when not set. */
  modes?: ComposerOption[]
  mode?: string
  onModeChange?: (id: string) => void
  /** Effort, a four-step meter. Hidden when `onEffortChange` is not set. */
  effort?: EffortLevel
  onEffortChange?: (effort: EffortLevel) => void
  /**
   * The app's own controls in the bottom row, after the pickers: a widget zone, or ComposerChoice and EffortMenu in
   * place of the built-in pickers. They make way for the dictation's status while it records.
   */
  tools?: JSX.Element
  /** The same at the row's end, before the microphone and the send button. */
  toolsEnd?: JSX.Element
  /** The assistant is working: the composer becomes the running bar with a Stop button. */
  running?: boolean
  /** Text of the running bar: "Running tests…". Default "Working…". */
  runningLabel?: string
  /**
   * The assistant is working and still takes messages: the composer stays, and its round button stops the run while
   * nothing is typed and sends (steers) once something is.
   */
  working?: boolean
  /** Stop (the button, or Esc while running or working). */
  onStop?: () => void
  /**
   * Dictation. Without it, the composer dictates by itself when a TranscriberProvider is above it (the transcript lands
   * at the caret); `false` turns that off. With a state, it only shows the state and calls back.
   */
  dictation?: DictationState | false
  disabled?: boolean
}

export interface ComposerAttachmentsProps {
  attachments: ComposerAttachment[]
  /** Draws a remove button on each. */
  onRemove?: (id: string) => void
}

/** crow.composer-attachments@1: the attachments above the composer's text, a thumbnail for an image, else a chip. */
export const ComposerAttachments = part<ComposerAttachmentsProps>("crow.composer-attachments@1", (props) => {
  ensureCrowStyles()
  return (
    <div class="cr-composer__attachments" data-part="composer-attachments" role="list" aria-label="Attachments">
      <For each={props.attachments}>
        {(a) => (
          <Show
            when={a.kind === "image" && a.preview}
            fallback={
              <span class="cr-composer__attachment" role="listitem">
                <Chip icon={a.icon ?? "file"} onRemove={props.onRemove ? () => props.onRemove?.(a.id) : undefined}>
                  {a.name}
                </Chip>
              </span>
            }
          >
            {(preview) => (
              <span class="cr-composer__thumb" role="listitem" data-kind="image" title={a.name}>
                <img class="cr-composer__thumb-img" src={preview()} alt={a.name} draggable={false} />
                <Show when={props.onRemove}>
                  <span class="cr-composer__thumb-remove">
                    <IconButton icon="x" size="sm" label={`Remove ${a.name}`} onClick={() => props.onRemove?.(a.id)} />
                  </span>
                </Show>
              </span>
            )}
          </Show>
        )}
      </For>
    </div>
  )
})

const MENU_NAMES: Record<TriggerChar, string> = { "/": "Commands", "@": "Mentions", $: "Skills" }

/** A menu row's mark: initials for a person, else the item's icon. */
function Mark(props: { char: TriggerChar; item: ComposerItem }): JSX.Element {
  return (
    <span class="cr-composer-menu__mark" data-trigger={props.char} data-kind={props.item.kind}>
      <Show
        when={props.item.kind === "person"}
        fallback={<Show when={props.item.icon}>{(n) => <Icon name={n()} size="sm" />}</Show>}
      >
        <Avatar name={props.item.label} size="sm" decorative />
      </Show>
    </span>
  )
}

/** One choice of the phone's options sheet: a heading and the kit's radio group. */
function OptionGroup(props: {
  title: string
  value: string | undefined
  options: ComposerOption[]
  onChange: (id: string) => void
}): JSX.Element {
  const id = createUniqueId()
  return (
    <section class="cr-composer__sheet-group">
      <h3 class="cr-composer__sheet-title" id={id}>
        {props.title}
      </h3>
      <RadioGroup
        labelledBy={id}
        value={props.value}
        options={props.options.map((o) => ({ value: o.id, label: o.label, help: o.description }))}
        onChange={(v) => props.onChange(v)}
      />
    </section>
  )
}

/** The label with the typed query underlined. */
function Matched(props: { label: string; range?: [number, number] }): JSX.Element {
  return (
    <Show when={props.range} fallback={props.label}>
      {(r) => (
        <>
          {props.label.slice(0, r()[0])}
          <mark class="cr-composer-menu__match">{props.label.slice(r()[0], r()[1])}</mark>
          {props.label.slice(r()[1])}
        </>
      )}
    </Show>
  )
}

export const Composer = part<ComposerProps>("crow.composer@1", (props) => {
  ensureCrowStyles()
  const [value, setValue] = createControllable<ComposerValue>({
    value: () => props.value,
    defaultValue: props.defaultValue ?? [],
    onChange: (v) => props.onValueChange?.(v),
  })
  const [caret, setCaret] = createSignal(0)
  const [focused, setFocused] = createSignal(false)
  const [root, setRoot] = createSignal<HTMLDivElement>()
  const [editorAdapter, setEditorAdapter] = createSignal<ComposerEditor>()
  let editor: HTMLDivElement | undefined
  let composing = false
  // The editor's flat text as the menu last heard it, to report each edit as a range and what replaced it.
  let heard = ""

  // Dictation of its own, from the transcriber in context, unless the caller drives it.
  const auto = useDictation({
    enabled: () => props.dictation === undefined && !props.disabled,
    insert: (text) => {
      if (!editor) return
      editor.focus()
      const flatNow = flatOfSegments(value())
      const at = Math.min(caret(), flatNow.length)
      selectFlat(editor, at)
      insertText(joinDictated(flatNow.slice(0, at), text, flatNow.slice(at)))
    },
  })
  const dictation = (): DictationState | undefined =>
    props.dictation === false
      ? undefined
      : (props.dictation ?? (auto.available() || auto.state().state !== "idle" ? auto.state() : undefined))
  const dictState = () => dictation()?.state ?? "idle"
  const hasText = () => dictState() === "idle" || dictState() === "blocked"
  /** A blocked microphone or a failed dictation, shown above the composer. */
  const dictNotice = () => dictState() === "blocked" || (dictState() === "idle" && Boolean(dictation()?.error))
  /** Recording or transcribing: the bottom row shows the dictation's status in place of the options. */
  const dictBusy = () => dictState() === "recording" || dictState() === "transcribing"

  const flat = createMemo(() => flatOfSegments(value()))
  const itemsFor = (char: TriggerChar | null | undefined): ComposerItem[] =>
    (char === "/" ? props.commands : char === "$" ? props.skills : char === "@" ? props.mentions : undefined) ?? []

  // ---------- the trigger menu ----------

  const [menuChar, setMenuChar] = createSignal<TriggerChar | null>(null)
  const [tab, setTab] = createSignal("All")
  const rules = createMemo(() =>
    (["/", "@", "$"] as const)
      .filter((c) => itemsFor(c).length > 0 || props.onQuery)
      .map((c) => ({
        ...triggerRule(c),
        // The rows are drawn and ordered by filterItems, so the menu filters nothing itself.
        filter: false as const,
        insert: (item: { value: unknown; label: string }): TokenInsert => ({
          type: c,
          value: String(item.value),
          label: item.label,
          data: { trigger: c },
        }),
      })),
  )
  const tabs = createMemo(() => tabsOf(itemsFor(menuChar())))
  const matches = (char: string | null, query: string): Match<ComposerItem>[] => {
    const items = itemsFor(char as TriggerChar).filter((i) => tab() === "All" || i.group === tab())
    return filterItems(items, query)
  }

  const typed = createMemo(() => {
    if (!props.onQuery || props.running || props.disabled || !focused()) return null
    const t = findTrigger(flat(), caret())
    return t ? `${t.char}${t.query}` : null
  })
  createEffect(
    typed,
    (t) => {
      props.onQuery?.(t ? { trigger: t[0] as TriggerChar, query: t.slice(1) } : null)
    },
    { defer: true },
  )

  // ---------- reading and writing the field ----------

  const history = createHistory({ value: untrack(() => value()), caret: 0 })

  /** Tells the menu what the last edit was. */
  const tell = (user: boolean) => {
    if (!editor) return
    const now = flatOfSegments(readSegments(editor))
    const edit = flatEdit(heard, now)
    heard = now
    if (edit.range.start !== edit.range.end || edit.inserted) editorAdapter()?.emit({ type: "input", ...edit, user })
  }

  // The DOM is the source while someone edits and the value is the source when it changes from outside: draw only
  // when the two disagree, and keep the caret where it was.
  createEffect(
    () => ({ next: value(), blocked: composing || props.running || dictState() === "recording" }),
    ({ next, blocked }) => {
      if (!editor || blocked) return
      if (sameSegments(readSegments(editor), next)) return
      const at = caretFlat(editor)
      renderSegments(editor, next, kitArt)
      if (at !== null && document.activeElement === editor) selectFlat(editor, Math.min(at, flatOfSegments(next).length))
      tell(false)
    },
  )

  /** Reads the editor into the value, and the caret into the trigger state. */
  const sync = (options: { typing?: boolean } = {}) => {
    if (!editor) return
    let next = readSegments(editor)
    // Anything but text and chips (a wrapper the browser added) is turned back into plain nodes. Not while composing:
    // replacing nodes would end the composition.
    if (!composing && !isCanonical(editor)) {
      const at = caretFlat(editor)
      renderSegments(editor, next, kitArt)
      if (at !== null) selectFlat(editor, Math.min(at, flatOfSegments(next).length))
    }
    next = normalizeSegments(next)
    const at = caretFlat(editor) ?? caret()
    if (!sameSegments(next, value())) setValue(next)
    setCaret(at)
    if (!composing) history.record({ value: next, caret: at }, options.typing ?? false)
    tell(true)
  }
  const syncCaret = () => {
    if (!editor) return
    keepOutOfChips(editor)
    const at = caretFlat(editor)
    if (at !== null) setCaret(at)
    editorAdapter()?.emit({ type: "selection" })
  }
  const onSelectionChange = () => {
    if (editor && document.activeElement === editor && !composing) syncCaret()
  }

  /** Writes text or a picked item over a flat range: the menu's way in. */
  const replace = (range: TextRange, content: string | TokenInsert) => {
    if (!editor) return
    if (typeof content === "string") {
      replaceFlat(editor, range.start, range.end, content ? [document.createTextNode(content)] : [])
      sync()
      return
    }
    const char = ((content.data?.trigger as string | undefined) ?? content.type) as TriggerChar
    const item = itemsFor(char).find((i) => i.id === content.value)
    const chip: ComposerChip = {
      type: "chip",
      trigger: char,
      id: content.value,
      label: item?.label ?? content.label,
      ...(item?.kind ? { kind: item.kind } : {}),
      ...(item?.icon ? { icon: item.icon } : {}),
    }
    const after = flatOfSegments(readSegments(editor)).slice(range.end)
    const nodes: Node[] = [renderChip(chip, document, kitArt)]
    if (!after.startsWith(" ")) nodes.push(document.createTextNode(" "))
    const at = replaceFlat(editor, range.start, range.end, nodes)
    // Past the space that follows the chip, so typing goes on after it.
    if (after.startsWith(" ")) selectFlat(editor, at + 1)
    sync()
    // Focusing a field that already has focus moves the caret in some browsers, so only when it is elsewhere.
    if (document.activeElement !== editor) editor.focus()
  }

  const attach = (el: HTMLDivElement) => {
    editor = el
    renderSegments(el, untrack(value), kitArt)
    heard = flatOfSegments(untrack(value))
    setEditorAdapter(
      createComposerEditor({
        element: el,
        composing: () => composing,
        replace,
        submit: () => submit(),
      }),
    )
  }

  onSettled(() => {
    document.addEventListener("selectionchange", onSelectionChange)
    history.reset({ value: untrack(value), caret: flatOfSegments(untrack(value)).length })
    return () => document.removeEventListener("selectionchange", onSelectionChange)
  })

  const restore = (entry: { value: ComposerValue; caret: number }) => {
    if (!editor) return
    renderSegments(editor, entry.value, kitArt)
    setValue(entry.value)
    selectFlat(editor, Math.min(entry.caret, flatOfSegments(entry.value).length))
    tell(true)
    syncCaret()
  }

  const canSend = () => !isBlank(value()) && !props.disabled
  const submit = () => {
    if (!canSend()) return
    const sent = value()
    props.onSubmit?.({ value: sent, text: segmentsToText(sent), attachments: props.attachments ?? [] })
    if (props.value === undefined) {
      if (editor) renderSegments(editor, [], kitArt)
      setValue([])
      setCaret(0)
      history.reset({ value: [], caret: 0 })
      tell(false)
    }
  }
  const insertText = (text: string) => {
    if (!editor || text === "") return
    insertTextAtSelection(editor, text)
    sync()
  }
  const removeChip = (range: { start: number; end: number }) => {
    if (!editor) return
    replaceFlat(editor, range.start, range.end, [])
    sync()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // The trigger menu took it (arrows, Enter or Tab on a row, Escape), or an input method is composing.
    if (event.defaultPrevented || composing || event.isComposing || event.keyCode === 229) return
    if (props.dictation === undefined && auto.onKeyDown(event)) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      // Our own undo, since the browser's does not survive the edits made here (and sends no redo).
      const key = event.key.toLowerCase()
      const redo = (key === "z" && event.shiftKey) || (key === "y" && !event.metaKey)
      if (key === "z" || redo) {
        event.preventDefault()
        const entry = redo ? history.redo() : history.undo()
        if (entry) restore(entry)
        return
      }
    }
    if (event.key === "Enter") {
      event.preventDefault()
      if (event.shiftKey) insertText("\n")
      else submit()
      return
    }
    if ((event.key === "Backspace" || event.key === "Delete") && editor && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const range = chipToDelete(editor, event.key === "Backspace" ? "backward" : "forward")
      if (range) {
        event.preventDefault()
        removeChip(range)
      }
    }
  }
  const onBeforeInput = (event: InputEvent) => {
    const type = event.inputType
    if (type === "historyUndo" || type === "historyRedo") {
      event.preventDefault()
      const entry = type === "historyUndo" ? history.undo() : history.redo()
      if (entry) restore(entry)
    } else if (type.startsWith("format")) {
      // No bold or italics: the value is text and chips.
      event.preventDefault()
    } else if (type === "insertParagraph") {
      // A virtual keyboard's Enter, which sends no key event we can tell from typing.
      event.preventDefault()
      if (!composing && !menuOpen()) submit()
    } else if (type === "insertLineBreak") {
      event.preventDefault()
      insertText("\n")
    } else if (type === "insertFromDrop" || type === "insertFromYank") {
      event.preventDefault()
      insertText(cleanPlainText(event.dataTransfer?.getData("text/plain") ?? ""))
    }
  }
  const onPaste = (event: ClipboardEvent) => {
    // Plain text only: no markup, no styles from wherever it was copied. Files (a pasted screenshot) go to
    // onAttachFiles.
    event.preventDefault()
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length && props.onAttachFiles) props.onAttachFiles(files)
    const text = event.clipboardData?.getData("text/plain") ?? ""
    if (text) insertText(cleanPlainText(text))
  }
  const [dropping, setDropping] = createSignal(false)
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files")
  const onDragOver = (e: DragEvent) => {
    if (!props.onAttachFiles || !hasFiles(e)) return
    e.preventDefault()
    setDropping(true)
  }
  const onDrop = (e: DragEvent) => {
    setDropping(false)
    if (!props.onAttachFiles || !hasFiles(e)) return
    e.preventDefault()
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length) props.onAttachFiles(files)
  }

  const [menuOpen, setMenuOpen] = createSignal(false)
  const onMenuOpen = (open: boolean, details: { trigger: string | null }) => {
    setMenuOpen(open)
    if (open && details.trigger !== untrack(menuChar)) {
      setMenuChar(details.trigger as TriggerChar)
      setTab("All")
    }
  }
  const onMenuSelect = (id: unknown, details: TriggerMenuSelectDetails<unknown>) => {
    const char = details.trigger as TriggerChar
    const item = itemsFor(char).find((i) => i.id === id)
    if (item) props.onPick?.({ trigger: char, item })
  }

  // ---------- the bottom row ----------

  const effortIndex = () =>
    Math.max(
      0,
      EFFORTS.findIndex((e) => e.id === (props.effort ?? "medium")),
    )
  const chosen = (list: ComposerOption[] | undefined, id: string | undefined) => list?.find((o) => o.id === id) ?? list?.[0]
  // On a phone the model, mode and effort are one compact control that opens a sheet, not a row of pickers.
  const [options, setOptions] = createSignal(false)
  const hasOptions = () => Boolean(props.models?.length || props.modes?.length || props.onEffortChange)
  const optionsSummary = () =>
    [
      props.models?.length ? chosen(props.models, props.model)?.label : "",
      props.modes?.length ? chosen(props.modes, props.mode)?.label : "",
      props.onEffortChange ? EFFORTS[effortIndex()]?.label : "",
    ]
      .filter(Boolean)
      .join(", ")

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the composer stops a run; the controls inside take the keys
    <div
      data-part="composer"
      class="cr-composer"
      data-running={props.running ? "" : undefined}
      ref={setRoot}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && (props.running || props.working)) props.onStop?.()
      }}
    >
      <TriggerMenu editor={editorAdapter()} triggers={rules()} onSelect={onMenuSelect} onOpenChange={onMenuOpen}>
        <Show
          when={!props.running}
          fallback={
            <div class="cr-composer__box cr-composer__box--bar" role="status">
              <StatusDot tone="info" pulse />
              <span class="cr-composer__status">{props.runningLabel ?? "Working…"}</span>
              <Kbd>Esc</Kbd>
              <button
                type="button"
                class="cr-composer__send"
                data-variant="stop"
                aria-label="Stop"
                onClick={() => props.onStop?.()}
              >
                <Icon name="square" />
              </button>
            </div>
          }
        >
          <Show when={props.notice || dictNotice()}>
            <div class="cr-composer__notice" data-part="composer-notice">
              {props.notice}
              <Show when={dictation()}>{(d) => <Dictation dictation={d()} piece="notice" />}</Show>
            </div>
          </Show>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files; the field inside is the control */}
          <div
            class="cr-composer__box"
            data-dictation={dictState()}
            data-dropping={dropping() ? "" : undefined}
            data-disabled={props.disabled ? "" : undefined}
            onDragOver={onDragOver}
            onDragLeave={() => setDropping(false)}
            onDrop={onDrop}
          >
            <Show when={(props.attachments?.length ?? 0) > 0}>
              <ComposerAttachments
                attachments={props.attachments ?? []}
                onRemove={props.onRemoveAttachment ? (id) => props.onRemoveAttachment?.(id) : undefined}
              />
            </Show>

            {/* The text heard so far takes the field's place, where the typed text will go. */}
            <Show when={dictation()}>{(d) => <Dictation dictation={d()} piece="live" />}</Show>

            <div class="cr-composer__field" hidden={!hasText()}>
              <Show when={isBlank(value())}>
                <span class="cr-composer__placeholder" aria-hidden="true">
                  {props.placeholder ?? "Ask anything…"}
                </span>
              </Show>
              {/* biome-ignore lint/a11y/useFocusableInteractive: contenteditable makes it focusable */}
              <div
                ref={attach}
                class="cr-composer__editor"
                data-part="composer-input"
                contenteditable={props.disabled ? "false" : "true"}
                role="textbox"
                aria-multiline="true"
                aria-label="Message"
                aria-disabled={props.disabled ? "true" : undefined}
                spellcheck={true}
                onInput={() => sync({ typing: true })}
                onBeforeInput={onBeforeInput}
                onKeyDown={onKeyDown}
                onKeyUp={(e) => !["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(e.key) && syncCaret()}
                onMouseUp={syncCaret}
                onPaste={onPaste}
                onFocus={() => {
                  setFocused(true)
                  syncCaret()
                }}
                onBlur={() => setFocused(false)}
                onCompositionStart={() => {
                  composing = true
                  editorAdapter()?.emit({ type: "compositionstart" })
                }}
                onCompositionEnd={() => {
                  composing = false
                  editorAdapter()?.emit({ type: "compositionend" })
                  sync({ typing: true })
                }}
              />
            </div>

            <div class="cr-composer__bar">
              <Show when={!dictBusy()} fallback={<Dictation dictation={dictation() as DictationState} piece="status" />}>
                <Show when={props.onAttach}>
                  <IconButton label="Attach" icon="plus" onClick={() => props.onAttach?.()} />
                </Show>
                <Show when={phone() && hasOptions()}>
                  <button
                    type="button"
                    class="cr-composer__options"
                    data-part="composer-options"
                    aria-label={`Options: ${optionsSummary()}`}
                    aria-haspopup="dialog"
                    aria-expanded={options() ? "true" : "false"}
                    onClick={() => setOptions(true)}
                  >
                    <Icon name="sliders-horizontal" size="sm" />
                    <span class="cr-composer__options-text">
                      {props.models?.length ? chosen(props.models, props.model)?.label : optionsSummary()}
                    </span>
                    <Show when={props.onEffortChange}>
                      <EffortBars level={effortIndex()} />
                    </Show>
                  </button>
                  <Sheet open={options()} title="Options" onClose={() => setOptions(false)}>
                    <div class="cr-composer__sheet">
                      <Show when={props.models?.length}>
                        <OptionGroup
                          title="Model"
                          value={chosen(props.models, props.model)?.id}
                          options={props.models ?? []}
                          onChange={(id) => props.onModelChange?.(id)}
                        />
                      </Show>
                      <Show when={props.modes?.length}>
                        <OptionGroup
                          title="Mode"
                          value={chosen(props.modes, props.mode)?.id}
                          options={props.modes ?? []}
                          onChange={(id) => props.onModeChange?.(id)}
                        />
                      </Show>
                      <Show when={props.onEffortChange}>
                        <OptionGroup
                          title="Effort"
                          value={EFFORTS[effortIndex()]?.id}
                          options={[...EFFORTS]}
                          onChange={(id) => props.onEffortChange?.(id as EffortLevel)}
                        />
                      </Show>
                    </div>
                  </Sheet>
                </Show>
                <Show when={!phone() && props.models?.length}>
                  <ComposerChoice
                    label="Model"
                    options={props.models ?? []}
                    value={props.model}
                    onChange={(id) => props.onModelChange?.(id)}
                  />
                </Show>
                <Show when={!phone() && props.modes?.length}>
                  <ComposerChoice
                    label="Mode"
                    options={props.modes ?? []}
                    value={props.mode}
                    onChange={(id) => props.onModeChange?.(id)}
                  />
                </Show>
                <Show when={!phone() && props.onEffortChange}>
                  <EffortMenu value={props.effort} onChange={(e) => props.onEffortChange?.(e)} />
                </Show>
                <Show when={props.tools}>
                  <div class="cr-composer__tools" data-part="composer-tools">
                    {props.tools}
                  </div>
                </Show>
                <span class="cr-composer__spacer" />
                <Show when={props.toolsEnd}>
                  <div class="cr-composer__tools" data-part="composer-tools-end">
                    {props.toolsEnd}
                  </div>
                </Show>
              </Show>
              <Show when={dictation()}>
                <Show
                  when={dictState() === "recording"}
                  fallback={
                    <IconButton
                      label={dictState() === "transcribing" ? "Transcribing" : "Start dictation"}
                      shortcut={props.dictation === undefined ? DICTATION_KEY.keys : undefined}
                      icon="mic"
                      disabled={dictState() === "transcribing" || dictState() === "blocked" || props.disabled}
                      onClick={() => dictation()?.onStart?.()}
                    />
                  }
                >
                  <IconButton label="Cancel dictation" icon="x" onClick={() => dictation()?.onCancel?.()} />
                  <button
                    type="button"
                    class="cr-composer__send"
                    aria-label="Finish dictation"
                    onClick={() => dictation()?.onFinish?.()}
                  >
                    <Icon name="check" />
                  </button>
                </Show>
              </Show>
              <Show when={dictState() !== "recording"}>
                {/* While the assistant works and nothing is typed, the one round button stops it; with text it sends. */}
                <Show
                  when={props.working && !canSend()}
                  fallback={
                    <button
                      type="button"
                      class="cr-composer__send"
                      data-part="composer-send"
                      aria-label="Send"
                      disabled={!canSend()}
                      onClick={submit}
                    >
                      <Icon name="send" />
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="cr-composer__send"
                    data-variant="stop"
                    aria-label="Stop"
                    title="Stop (Esc)"
                    data-part="composer-stop"
                    onClick={() => props.onStop?.()}
                  >
                    <Icon name="square" />
                  </button>
                </Show>
              </Show>
            </div>
          </div>
        </Show>

        <TriggerMenuContent
          class="sp-ui sp-menu cr-composer-menu"
          data-presentation={phone() ? "sheet" : "popover"}
          anchor={root()}
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
        >
          <Show when={tabs().length > 0}>
            <div class="cr-composer-menu__tabs">
              <For each={tabs()}>
                {(t) => (
                  <button
                    type="button"
                    tabindex="-1"
                    class="cr-composer-menu__tab"
                    aria-pressed={tab() === t ? "true" : "false"}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <TriggerMenuList class="cr-composer-menu__list" aria-label={MENU_NAMES[menuChar() ?? "/"]}>
            {(state: { trigger: string | null; query: string }) => (
              <For each={matches(state.trigger, state.query)}>
                {(m) => (
                  <TriggerMenuItem value={m.item.id} label={m.item.label} class="sp-menu__item cr-composer-menu__item">
                    <Mark char={state.trigger as TriggerChar} item={m.item} />
                    <span class="cr-composer-menu__text">
                      <span class="cr-composer-menu__name" data-trigger={state.trigger}>
                        {state.trigger !== "@" ? state.trigger : ""}
                        <Matched label={m.item.label} range={m.range} />
                      </span>
                      <Show when={m.item.description}>
                        <span class="cr-composer-menu__desc">{m.item.description}</span>
                      </Show>
                    </span>
                    <Show when={m.item.meta}>
                      <span class="cr-composer-menu__meta">{m.item.meta}</span>
                    </Show>
                  </TriggerMenuItem>
                )}
              </For>
            )}
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
    </div>
  )
})
