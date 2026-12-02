// crow.composer@1: the AI input. An editable field with `/`, `@` and `$` trigger menus, attachments, model, mode and
// effort pickers, dictation and send or stop. It does no network or microphone work.
//
// Picked commands, mentions and skills are chips inside the text: atomic (one backspace removes one, the caret never
// enters it) and reported in `value` as chip segments between text segments. The trigger menus use Base UI's Popover
// connected to the contenteditable through an editor adapter (adapter.ts).

import { Popover } from "@base-ui/react/popover"
import { Avatar, Chip, Icon, IconButton, Kbd, RadioGroup, Sheet, StatusDot, usePhone } from "@crow/kit"
import {
  type FormEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { ComposerChoice, type ComposerOption, EFFORTS, EffortBars, type EffortLevel, EffortMenu } from "../chat/EffortMenu"
import { Dictation, type DictationState, joinDictated, useDictation } from "../dictation"
import { DICTATION_KEY } from "../dictation/logic"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import { type ComposerEditor, createComposerEditor, type TextRange, type TokenInsert } from "./adapter"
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
import { type ActiveTrigger, filterItems, findTrigger, type TriggerChar, tabsOf } from "./triggers"
import { useControllable } from "./util"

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
  notice?: ReactNode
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
  tools?: ReactNode
  /** The same at the row's end, before the microphone and the send button. */
  toolsEnd?: ReactNode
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
    <div className="cr-composer__attachments" data-part="composer-attachments" role="list" aria-label="Attachments">
      {props.attachments.map((a) =>
        a.kind === "image" && a.preview ? (
          <span key={a.id} className="cr-composer__thumb" role="listitem" data-kind="image" title={a.name}>
            <img className="cr-composer__thumb-img" src={a.preview} alt={a.name} draggable={false} />
            {props.onRemove ? (
              <span className="cr-composer__thumb-remove">
                <IconButton icon="x" size="sm" label={`Remove ${a.name}`} onClick={() => props.onRemove?.(a.id)} />
              </span>
            ) : null}
          </span>
        ) : (
          <span key={a.id} className="cr-composer__attachment" role="listitem">
            <Chip icon={a.icon ?? "file"} onRemove={props.onRemove ? () => props.onRemove?.(a.id) : undefined}>
              {a.name}
            </Chip>
          </span>
        ),
      )}
    </div>
  )
})

const MENU_NAMES: Record<TriggerChar, string> = { "/": "Commands", "@": "Mentions", $: "Skills" }

/** A menu row's mark: initials for a person, else the item's icon. */
function Mark(props: { char: TriggerChar; item: ComposerItem }): ReactNode {
  return (
    <span className="cr-composer-menu__mark" data-trigger={props.char} data-kind={props.item.kind}>
      {props.item.kind === "person" ? (
        <Avatar name={props.item.label} size="sm" decorative />
      ) : props.item.icon ? (
        <Icon name={props.item.icon} size="sm" />
      ) : null}
    </span>
  )
}

/** One choice of the phone's options sheet: a heading and the kit's radio group. */
function OptionGroup(props: {
  title: string
  value: string | undefined
  options: ComposerOption[]
  onChange: (id: string) => void
}): ReactNode {
  const id = useId()
  return (
    <section className="cr-composer__sheet-group">
      <h3 className="cr-composer__sheet-title" id={id}>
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

/** The items a trigger character offers: commands for `/`, skills for `$`, mentions for `@`. */
function itemsOfTrigger(
  char: TriggerChar | null | undefined,
  commands: ComposerItem[] | undefined,
  skills: ComposerItem[] | undefined,
  mentions: ComposerItem[] | undefined,
): ComposerItem[] {
  return (char === "/" ? commands : char === "$" ? skills : char === "@" ? mentions : undefined) ?? []
}

/** The label with the typed query underlined. */
function Matched(props: { label: string; range?: [number, number] }): ReactNode {
  if (!props.range) return props.label
  const [start, end] = props.range
  return (
    <>
      {props.label.slice(0, start)}
      <mark className="cr-composer-menu__match">{props.label.slice(start, end)}</mark>
      {props.label.slice(end)}
    </>
  )
}

export const Composer = part<ComposerProps>("crow.composer@1", (props) => {
  ensureCrowStyles()
  const isPhone = usePhone()
  const menuId = useId()
  const [value, setValue] = useControllable<ComposerValue>({
    value: props.value,
    defaultValue: props.defaultValue ?? [],
    onChange: props.onValueChange,
  })
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const editorRef = useRef<HTMLDivElement | null>(null)
  const adapterRef = useRef<ComposerEditor | undefined>(undefined)
  const composingRef = useRef(false)
  // The editor's flat text as the menu last heard it, to report each edit as a range and what replaced it.
  const heardRef = useRef("")

  const valueRef = useRef(value)
  valueRef.current = value
  const caretRef = useRef(caret)
  caretRef.current = caret
  const propsRef = useRef(props)
  propsRef.current = props

  const itemsFor = (char: TriggerChar | null | undefined): ComposerItem[] => {
    const p = propsRef.current
    return itemsOfTrigger(char, p.commands, p.skills, p.mentions)
  }

  // Dictation of its own, from the transcriber in context, unless the caller drives it.
  const auto = useDictation({
    enabled: () => propsRef.current.dictation === undefined && !propsRef.current.disabled,
    insert: (text) => {
      const editor = editorRef.current
      if (!editor) return
      editor.focus()
      const flatNow = flatOfSegments(valueRef.current)
      const at = Math.min(caretRef.current, flatNow.length)
      selectFlat(editor, at)
      insertText(joinDictated(flatNow.slice(0, at), text, flatNow.slice(at)))
    },
  })
  const autoAvail = auto.available()
  const autoState = auto.state()
  const dictation: DictationState | undefined =
    props.dictation === false ? undefined : (props.dictation ?? (autoAvail || autoState.state !== "idle" ? autoState : undefined))
  const dictState = dictation?.state ?? "idle"
  const hasText = dictState === "idle" || dictState === "blocked"
  /** A blocked microphone or a failed dictation, shown above the composer. */
  const dictNotice = dictState === "blocked" || (dictState === "idle" && Boolean(dictation?.error))
  /** Recording or transcribing: the bottom row shows the dictation's status in place of the options. */
  const dictBusy = dictState === "recording" || dictState === "transcribing"

  const flat = useMemo(() => flatOfSegments(value), [value])

  // ---------- the trigger menu ----------

  const [menuTrigger, setMenuTrigger] = useState<ActiveTrigger | null>(null)
  const [tab, setTab] = useState("All")
  const [highlighted, setHighlighted] = useState(0)
  const dismissedRef = useRef<ActiveTrigger | null>(null)
  const menuTriggerRef = useRef(menuTrigger)
  menuTriggerRef.current = menuTrigger

  const triggerEnabled = (char: TriggerChar): boolean => itemsFor(char).length > 0 || Boolean(propsRef.current.onQuery)

  const menuOpen = Boolean(menuTrigger && !props.running && !props.disabled && !composingRef.current)
  const menuChar = menuTrigger?.char ?? null
  const tabs = useMemo(
    () => tabsOf(itemsOfTrigger(menuChar, props.commands, props.skills, props.mentions)),
    [menuChar, props.commands, props.skills, props.mentions],
  )
  const matches = useMemo(() => {
    if (!menuTrigger) return []
    const items = itemsOfTrigger(menuTrigger.char, props.commands, props.skills, props.mentions).filter(
      (i) => tab === "All" || i.group === tab,
    )
    return filterItems(items, menuTrigger.query)
  }, [menuTrigger, tab, props.commands, props.skills, props.mentions])

  const activeIdx = matches.length > 0 ? Math.min(Math.max(0, highlighted), matches.length - 1) : -1

  const updateTriggerFromEdit = (flatNow: string, at: number) => {
    const t = findTrigger(flatNow, at)
    if (!t || !triggerEnabled(t.char)) {
      dismissedRef.current = null
      setMenuTrigger(null)
      return
    }
    const d = dismissedRef.current
    if (d && d.char === t.char && d.start === t.start && d.query === t.query) return
    dismissedRef.current = null
    const prev = menuTriggerRef.current
    if (!prev || prev.char !== t.char) setTab("All")
    if (!prev || prev.char !== t.char || prev.query !== t.query || prev.start !== t.start) setHighlighted(0)
    setMenuTrigger(t)
  }

  const updateTriggerFromSelection = (flatNow: string, at: number) => {
    const t = findTrigger(flatNow, at)
    if (!t || !triggerEnabled(t.char)) {
      dismissedRef.current = null
      setMenuTrigger(null)
      return
    }
    const prev = menuTriggerRef.current
    if (prev && prev.char === t.char && prev.start === t.start) {
      if (prev.query !== t.query) {
        setHighlighted(0)
        setMenuTrigger(t)
      }
    }
  }

  const dismissMenu = () => {
    const cur = menuTriggerRef.current
    if (cur) dismissedRef.current = cur
    setMenuTrigger(null)
  }

  const typed = !props.onQuery || props.running || props.disabled || !focused ? null : findTrigger(flat, caret)
  const typedKey = typed ? `${typed.char}${typed.query}` : null
  const firstTypedRef = useRef(true)
  useEffect(() => {
    if (firstTypedRef.current) {
      firstTypedRef.current = false
      return
    }
    propsRef.current.onQuery?.(typedKey ? { trigger: typedKey[0] as TriggerChar, query: typedKey.slice(1) } : null)
  }, [typedKey])

  // ---------- reading and writing the field ----------

  const [history] = useState(() => createHistory({ value: valueRef.current, caret: 0 }))

  /** Tells the adapter what the last edit was. It reads only refs, so it is the same function on every render. */
  const tell = useCallback((user: boolean) => {
    const editor = editorRef.current
    if (!editor) return
    const now = flatOfSegments(readSegments(editor))
    const edit = flatEdit(heardRef.current, now)
    heardRef.current = now
    if (edit.range.start !== edit.range.end || edit.inserted) adapterRef.current?.emit({ type: "input", ...edit, user })
  }, [])

  // The adapter lives across renders, so it calls the latest `replace` and `submit` rather than the ones of the render
  // that created it.
  const editorActionsRef = useRef({ replace: (_range: TextRange, _content: string | TokenInsert) => {}, submit: () => {} })

  // Mount / remount the contenteditable (e.g. after `running` ends).
  useLayoutEffect(() => {
    const el = editorRef.current
    if (props.running || !el) {
      adapterRef.current = undefined
      return
    }
    renderSegments(el, valueRef.current, kitArt)
    heardRef.current = flatOfSegments(valueRef.current)
    history.reset({ value: valueRef.current, caret: flatOfSegments(valueRef.current).length })
    adapterRef.current = createComposerEditor({
      element: el,
      composing: () => composingRef.current,
      replace: (range, content) => editorActionsRef.current.replace(range, content),
      submit: () => editorActionsRef.current.submit(),
    })
  }, [props.running, history])

  // The DOM is the source while someone edits and the value is the source when it changes from outside: draw only
  // when the two disagree, and keep the caret where it was.
  const blocked = composingRef.current || props.running || dictState === "recording"
  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor || blocked) return
    if (sameSegments(readSegments(editor), value)) return
    const at = caretFlat(editor)
    renderSegments(editor, value, kitArt)
    if (at !== null && document.activeElement === editor) selectFlat(editor, Math.min(at, flatOfSegments(value).length))
    tell(false)
  }, [value, blocked, tell])

  /** Reads the editor into the value, and the caret into the trigger state. */
  const sync = (options: { typing?: boolean } = {}) => {
    const editor = editorRef.current
    if (!editor) return
    let next = readSegments(editor)
    // Anything but text and chips (a wrapper the browser added) is turned back into plain nodes. Not while composing:
    // replacing nodes would end the composition.
    if (!composingRef.current && !isCanonical(editor)) {
      const at = caretFlat(editor)
      renderSegments(editor, next, kitArt)
      if (at !== null) selectFlat(editor, Math.min(at, flatOfSegments(next).length))
    }
    next = normalizeSegments(next)
    const at = caretFlat(editor) ?? caretRef.current
    if (!sameSegments(next, valueRef.current)) setValue(next)
    setCaret(at)
    if (!composingRef.current) history.record({ value: next, caret: at }, options.typing ?? false)
    tell(true)
    if (!composingRef.current && !propsRef.current.running && !propsRef.current.disabled) {
      updateTriggerFromEdit(flatOfSegments(next), at)
    }
  }

  const syncCaret = () => {
    const editor = editorRef.current
    if (!editor) return
    keepOutOfChips(editor)
    const at = caretFlat(editor)
    if (at !== null) {
      setCaret(at)
      updateTriggerFromSelection(flatOfSegments(readSegments(editor)), at)
    }
    adapterRef.current?.emit({ type: "selection" })
  }

  const onSelectionChangeRef = useRef(() => {})
  onSelectionChangeRef.current = () => {
    const editor = editorRef.current
    if (editor && document.activeElement === editor && !composingRef.current) syncCaret()
  }
  useEffect(() => {
    const handler = () => onSelectionChangeRef.current()
    document.addEventListener("selectionchange", handler)
    return () => document.removeEventListener("selectionchange", handler)
  }, [])

  /** Writes text or a picked item over a flat range: the menu's way in. */
  const replace = (range: TextRange, content: string | TokenInsert) => {
    const editor = editorRef.current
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

  const pickItem = (item: ComposerItem) => {
    const t = menuTriggerRef.current
    if (!t) return
    dismissedRef.current = null
    setMenuTrigger(null)
    replace(
      { start: t.start, end: t.start + 1 + t.query.length },
      { type: t.char, value: item.id, label: item.label, data: { trigger: t.char } },
    )
    setMenuTrigger(null)
    propsRef.current.onPick?.({ trigger: t.char, item })
  }

  const restore = (entry: { value: ComposerValue; caret: number }) => {
    const editor = editorRef.current
    if (!editor) return
    renderSegments(editor, entry.value, kitArt)
    setValue(entry.value)
    selectFlat(editor, Math.min(entry.caret, flatOfSegments(entry.value).length))
    tell(true)
    syncCaret()
  }

  const canSend = !isBlank(value) && !props.disabled
  const submit = () => {
    if (!(!isBlank(valueRef.current) && !propsRef.current.disabled)) return
    const sent = valueRef.current
    propsRef.current.onSubmit?.({
      value: sent,
      text: segmentsToText(sent),
      attachments: propsRef.current.attachments ?? [],
    })
    if (propsRef.current.value === undefined) {
      const editor = editorRef.current
      if (editor) renderSegments(editor, [], kitArt)
      setValue([])
      setCaret(0)
      history.reset({ value: [], caret: 0 })
      tell(false)
      setMenuTrigger(null)
    }
  }
  editorActionsRef.current = { replace, submit }

  const insertText = (text: string) => {
    const editor = editorRef.current
    if (!editor || text === "") return
    insertTextAtSelection(editor, text)
    sync()
  }

  const removeChip = (range: { start: number; end: number }) => {
    const editor = editorRef.current
    if (!editor) return
    replaceFlat(editor, range.start, range.end, [])
    sync()
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const editor = editorRef.current
    const native = event.nativeEvent
    // An input method is composing: ignore menu/submit keys.
    if (event.defaultPrevented || composingRef.current || native.isComposing || event.keyCode === 229) return

    if (menuOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault()
        if (matches.length > 0) setHighlighted((i) => (i + 1) % matches.length)
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        if (matches.length > 0) setHighlighted((i) => (i - 1 + matches.length) % matches.length)
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const chosen = activeIdx >= 0 ? matches[activeIdx] : undefined
        if (chosen) {
          event.preventDefault()
          pickItem(chosen.item)
          return
        }
      }
      if (event.key === "Escape") {
        event.preventDefault()
        dismissMenu()
        return
      }
    }

    if (props.dictation === undefined && auto.onKeyDown(native)) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      // Our own undo, since the browser's does not survive the edits made here (and sends no redo).
      const k = event.key.toLowerCase()
      const redo = (k === "z" && event.shiftKey) || (k === "y" && !event.metaKey)
      if (k === "z" || redo) {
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

  // React doesn't attach native `beforeinput` reliably with `InputEvent.dataTransfer` in all test DOMs, so listen natively.
  const onBeforeInputRef = useRef<(e: InputEvent) => void>(() => {})
  onBeforeInputRef.current = (event: InputEvent) => {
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
      if (!composingRef.current && !menuOpen) submit()
    } else if (type === "insertLineBreak") {
      event.preventDefault()
      insertText("\n")
    } else if (type === "insertFromDrop" || type === "insertFromYank") {
      event.preventDefault()
      insertText(cleanPlainText(event.dataTransfer?.getData("text/plain") ?? ""))
    }
  }
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || props.running) return
    const listener = (e: Event) => onBeforeInputRef.current(e as InputEvent)
    editor.addEventListener("beforeinput", listener)
    return () => editor.removeEventListener("beforeinput", listener)
  }, [props.running])

  const onPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    // Plain text only: no markup, no styles from wherever it was copied. Files (a pasted screenshot) go to
    // onAttachFiles.
    event.preventDefault()
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length && props.onAttachFiles) props.onAttachFiles(files)
    const text = event.clipboardData?.getData("text/plain") ?? ""
    if (text) insertText(cleanPlainText(text))
  }

  const [dropping, setDropping] = useState(false)
  const hasFiles = (e: ReactDragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files")
  const onDragOver = (e: ReactDragEvent) => {
    if (!props.onAttachFiles || !hasFiles(e)) return
    e.preventDefault()
    setDropping(true)
  }
  const onDrop = (e: ReactDragEvent) => {
    setDropping(false)
    if (!props.onAttachFiles || !hasFiles(e)) return
    e.preventDefault()
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length) props.onAttachFiles(files)
  }

  // ---------- the bottom row ----------

  const effortIndex = Math.max(
    0,
    EFFORTS.findIndex((e) => e.id === (props.effort ?? "medium")),
  )
  const chosen = (list: ComposerOption[] | undefined, id: string | undefined) => list?.find((o) => o.id === id) ?? list?.[0]
  // On a phone the model, mode and effort are one compact control that opens a sheet, not a row of pickers.
  const [options, setOptions] = useState(false)
  const hasOptions = Boolean(props.models?.length || props.modes?.length || props.onEffortChange)
  const optionsSummary = [
    props.models?.length ? chosen(props.models, props.model)?.label : "",
    props.modes?.length ? chosen(props.modes, props.mode)?.label : "",
    props.onEffortChange ? EFFORTS[effortIndex]?.label : "",
  ]
    .filter(Boolean)
    .join(", ")

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the composer stops a run; the controls inside take the keys
    <div
      data-part="composer"
      className="cr-composer"
      data-running={props.running ? "" : undefined}
      ref={setRootEl}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && (props.running || props.working)) props.onStop?.()
      }}
    >
      {props.running ? (
        <div className="cr-composer__box cr-composer__box--bar" role="status">
          <StatusDot tone="info" pulse />
          <span className="cr-composer__status">{props.runningLabel ?? "Working…"}</span>
          <Kbd>Esc</Kbd>
          <button
            type="button"
            className="cr-composer__send"
            data-variant="stop"
            aria-label="Stop"
            onClick={() => props.onStop?.()}
          >
            <Icon name="square" />
          </button>
        </div>
      ) : (
        <>
          {props.notice || dictNotice ? (
            <div className="cr-composer__notice" data-part="composer-notice">
              {props.notice}
              {dictation ? <Dictation dictation={dictation} piece="notice" /> : null}
            </div>
          ) : null}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files; the field inside is the control */}
          <div
            className="cr-composer__box"
            data-dictation={dictState}
            data-dropping={dropping ? "" : undefined}
            data-disabled={props.disabled ? "" : undefined}
            onDragOver={onDragOver}
            onDragLeave={() => setDropping(false)}
            onDrop={onDrop}
          >
            {(props.attachments?.length ?? 0) > 0 ? (
              <ComposerAttachments
                attachments={props.attachments ?? []}
                onRemove={props.onRemoveAttachment ? (id) => props.onRemoveAttachment?.(id) : undefined}
              />
            ) : null}

            {/* The text heard so far takes the field's place, where the typed text will go. */}
            {dictation ? <Dictation dictation={dictation} piece="live" /> : null}

            <div className="cr-composer__field" hidden={!hasText}>
              {isBlank(value) ? (
                <span className="cr-composer__placeholder" aria-hidden="true">
                  {props.placeholder ?? "Ask anything…"}
                </span>
              ) : null}
              {/* A textbox that owns its suggestions through aria-activedescendant. ARIA gives a textbox no aria-expanded
                  (only a combobox, which can't be multiline), so an open menu shows as aria-controls and the active
                  option. The tabIndex states what contenteditable implies, and keeps it focusable when disabled. */}
              <div
                ref={editorRef}
                className="cr-composer__editor"
                data-part="composer-input"
                contentEditable={props.disabled ? "false" : "true"}
                suppressContentEditableWarning
                role="textbox"
                aria-multiline="true"
                aria-label="Message"
                aria-disabled={props.disabled ? "true" : undefined}
                aria-autocomplete="list"
                aria-controls={menuOpen ? `${menuId}-list` : undefined}
                aria-activedescendant={menuOpen && activeIdx >= 0 ? `${menuId}-opt-${activeIdx}` : undefined}
                tabIndex={props.disabled ? -1 : 0}
                spellCheck
                onInput={(_e: FormEvent<HTMLDivElement>) => sync({ typing: true })}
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
                  composingRef.current = true
                  adapterRef.current?.emit({ type: "compositionstart" })
                }}
                onCompositionEnd={() => {
                  composingRef.current = false
                  adapterRef.current?.emit({ type: "compositionend" })
                  sync({ typing: true })
                }}
              />
            </div>

            <div className="cr-composer__bar">
              {!dictBusy ? (
                <>
                  {props.onAttach ? <IconButton label="Attach" icon="plus" onClick={() => props.onAttach?.()} /> : null}
                  {isPhone && hasOptions ? (
                    <>
                      <button
                        type="button"
                        className="cr-composer__options"
                        data-part="composer-options"
                        aria-label={`Options: ${optionsSummary}`}
                        aria-haspopup="dialog"
                        aria-expanded={options ? "true" : "false"}
                        onClick={() => setOptions(true)}
                      >
                        <Icon name="sliders-horizontal" size="sm" />
                        <span className="cr-composer__options-text">
                          {props.models?.length ? chosen(props.models, props.model)?.label : optionsSummary}
                        </span>
                        {props.onEffortChange ? <EffortBars level={effortIndex} /> : null}
                      </button>
                      <Sheet open={options} title="Options" onClose={() => setOptions(false)}>
                        <div className="cr-composer__sheet">
                          {props.models?.length ? (
                            <OptionGroup
                              title="Model"
                              value={chosen(props.models, props.model)?.id}
                              options={props.models}
                              onChange={(id) => props.onModelChange?.(id)}
                            />
                          ) : null}
                          {props.modes?.length ? (
                            <OptionGroup
                              title="Mode"
                              value={chosen(props.modes, props.mode)?.id}
                              options={props.modes}
                              onChange={(id) => props.onModeChange?.(id)}
                            />
                          ) : null}
                          {props.onEffortChange ? (
                            <OptionGroup
                              title="Effort"
                              value={EFFORTS[effortIndex]?.id}
                              options={[...EFFORTS]}
                              onChange={(id) => props.onEffortChange?.(id as EffortLevel)}
                            />
                          ) : null}
                        </div>
                      </Sheet>
                    </>
                  ) : null}
                  {!isPhone && props.models?.length ? (
                    <ComposerChoice
                      label="Model"
                      options={props.models}
                      value={props.model}
                      onChange={(id) => props.onModelChange?.(id)}
                    />
                  ) : null}
                  {!isPhone && props.modes?.length ? (
                    <ComposerChoice
                      label="Mode"
                      options={props.modes}
                      value={props.mode}
                      onChange={(id) => props.onModeChange?.(id)}
                    />
                  ) : null}
                  {!isPhone && props.onEffortChange ? (
                    <EffortMenu value={props.effort} onChange={(e) => props.onEffortChange?.(e)} />
                  ) : null}
                  {props.tools ? (
                    <div className="cr-composer__tools" data-part="composer-tools">
                      {props.tools}
                    </div>
                  ) : null}
                  <span className="cr-composer__spacer" />
                  {props.toolsEnd ? (
                    <div className="cr-composer__tools" data-part="composer-tools-end">
                      {props.toolsEnd}
                    </div>
                  ) : null}
                </>
              ) : (
                <Dictation dictation={dictation as DictationState} piece="status" />
              )}
              {dictation ? (
                dictState === "recording" ? (
                  <>
                    <IconButton label="Cancel dictation" icon="x" onClick={() => dictation.onCancel?.()} />
                    <button
                      type="button"
                      className="cr-composer__send"
                      aria-label="Finish dictation"
                      onClick={() => dictation.onFinish?.()}
                    >
                      <Icon name="check" />
                    </button>
                  </>
                ) : (
                  <IconButton
                    label={dictState === "transcribing" ? "Transcribing" : "Start dictation"}
                    shortcut={props.dictation === undefined ? DICTATION_KEY.keys : undefined}
                    icon="mic"
                    disabled={dictState === "transcribing" || dictState === "blocked" || props.disabled}
                    onClick={() => dictation.onStart?.()}
                  />
                )
              ) : null}
              {dictState !== "recording" ? (
                /* While the assistant works and nothing is typed, the one round button stops it; with text it sends. */
                props.working && !canSend ? (
                  <button
                    type="button"
                    className="cr-composer__send"
                    data-variant="stop"
                    aria-label="Stop"
                    title="Stop (Esc)"
                    data-part="composer-stop"
                    onClick={() => props.onStop?.()}
                  >
                    <Icon name="square" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cr-composer__send"
                    data-part="composer-send"
                    aria-label="Send"
                    disabled={!canSend}
                    onClick={submit}
                  >
                    <Icon name="send" />
                  </button>
                )
              ) : null}
            </div>
          </div>
        </>
      )}

      <Popover.Root
        open={menuOpen}
        modal={false}
        onOpenChange={(open) => {
          if (!open) dismissMenu()
        }}
      >
        <Popover.Portal>
          <Popover.Positioner anchor={rootEl} side="top" align="start" sideOffset={6} collisionPadding={8}>
            <Popover.Popup
              className="sp-ui sp-menu cr-composer-menu"
              data-presentation={isPhone ? "sheet" : "popover"}
              initialFocus={false}
              finalFocus={false}
            >
              {tabs.length > 0 ? (
                <div className="cr-composer-menu__tabs">
                  {tabs.map((t) => (
                    <button
                      key={t}
                      type="button"
                      tabIndex={-1}
                      className="cr-composer-menu__tab"
                      aria-pressed={tab === t ? "true" : "false"}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setTab(t)
                        setHighlighted(0)
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ) : null}
              <div
                id={`${menuId}-list`}
                className="cr-composer-menu__list"
                role="listbox"
                aria-label={MENU_NAMES[menuChar ?? "/"]}
              >
                {matches.map((m, i) => {
                  const isHi = i === activeIdx
                  const char = menuChar ?? "/"
                  return (
                    // biome-ignore lint/a11y/useFocusableInteractive lint/a11y/useKeyWithClickEvents: options of an aria-activedescendant listbox keep focus in the textbox, whose arrow keys and Enter move and pick
                    <div
                      key={m.item.id}
                      id={`${menuId}-opt-${i}`}
                      role="option"
                      aria-selected={isHi ? "true" : "false"}
                      data-highlighted={isHi ? "" : undefined}
                      className="sp-menu__item cr-composer-menu__item"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlighted(i)}
                      onClick={() => pickItem(m.item)}
                    >
                      <Mark char={char} item={m.item} />
                      <span className="cr-composer-menu__text">
                        <span className="cr-composer-menu__name" data-trigger={char}>
                          {char !== "@" ? char : ""}
                          <Matched label={m.item.label} range={m.range} />
                        </span>
                        {m.item.description ? <span className="cr-composer-menu__desc">{m.item.description}</span> : null}
                      </span>
                      {m.item.meta ? <span className="cr-composer-menu__meta">{m.item.meta}</span> : null}
                    </div>
                  )
                })}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
})
