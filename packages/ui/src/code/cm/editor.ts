// The editor: CodeMirror 6 drawn with the kit's tokens. The language, the language server, the read-only state and the
// wrapping are compartments, so they change on an editor already shown.

import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands"
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language"
import { lintKeymap } from "@codemirror/lint"
import { findReferences, formatDocument, jumpToDefinition, renameSymbol } from "@codemirror/lsp-client"
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from "@codemirror/search"
import { Compartment, EditorState, type Extension } from "@codemirror/state"
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  tooltips,
} from "@codemirror/view"
import type { CodeAction, CodeMenuItem, CodeOptions, CodeSettings, EditorHandle } from "./api"
import { withoutReserved } from "./keys"
import { languageId, loadLanguage } from "./languages"
import { offers, refresh, track } from "./lsp"
import { crowTheme } from "./theme"

/** The extensions every view of code has: the look, the language's colours and the tooltips outside the editor. */
export function baseExtensions(): Extension[] {
  return [
    crowTheme,
    // The colours of a language CodeMirror has no theme for; ours come first and are the kit's.
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    // Tooltips and menus sit over the page, so a scroller or a card around the editor cannot cut them off.
    tooltips({ parent: document.body, position: "fixed" }),
  ]
}

/** Tab indents; Escape then Tab leaves the editor instead, so the keyboard is never trapped. */
function tabKeys(): Extension {
  let escaped = false
  return [
    EditorView.domEventObservers({
      keydown: (e) => {
        if (e.key !== "Escape" && e.key !== "Tab") escaped = false
      },
    }),
    keymap.of([
      {
        key: "Escape",
        run: () => {
          escaped = true
          return false
        },
      },
      {
        key: "Tab",
        run: (v) => {
          if (escaped) {
            escaped = false
            return false
          }
          return indentMore(v)
        },
        shift: (v) => {
          if (escaped) {
            escaped = false
            return false
          }
          return indentLess(v)
        },
      },
    ]),
  ]
}

/** How the code is set: its font comes from the kit's tokens in CSS, so only the settings are here. */
function settingsExtensions(s: CodeSettings, compartments: { wrap: Compartment; numbers: Compartment; indent: Compartment }) {
  return [
    compartments.wrap.of(s.wordWrap === "on" ? EditorView.lineWrapping : []),
    compartments.numbers.of(s.lineNumbers === false ? [] : [lineNumbers(), highlightActiveLineGutter()]),
    compartments.indent.of([EditorState.tabSize.of(s.tabSize ?? 2), indentUnit.of(" ".repeat(s.tabSize ?? 2))]),
  ]
}

/** The language ids of the `path` and `language` of an editor, as a language server wants them. */
const idOf = (o: { path?: string; language?: string }) => languageId(o.path, o.language)

/** An editor drawn at once; its language follows when it has loaded, which `ready` settles on. */
export function openEditor(mount: HTMLElement, options: CodeOptions): EditorHandle & { ready: Promise<void> } {
  const language = new Compartment()
  const readOnly = new Compartment()
  const server = new Compartment()
  const wrap = new Compartment()
  const numbers = new Compartment()
  const indent = new Compartment()
  let id = idOf(options)
  const editable = !options.view
  const settings = options.options ?? {}

  const state = EditorState.create({
    doc: options.value,
    extensions: [
      baseExtensions(),
      settingsExtensions(settings, { wrap, numbers, indent }),
      language.of([]),
      readOnly.of(EditorState.readOnly.of(!!options.readOnly || !!options.view)),
      server.of([]),
      EditorView.contentAttributes.of({ "aria-label": options.label }),
      drawSelection(),
      ...(editable
        ? [
            history(),
            indentOnInput(),
            bracketMatching(),
            closeBrackets(),
            autocompletion(),
            highlightActiveLine(),
            highlightSelectionMatches(),
            foldGutter(),
            tabKeys(),
            keymap.of(
              withoutReserved([
                ...closeBracketsKeymap,
                ...defaultKeymap,
                ...searchKeymap,
                ...historyKeymap,
                ...foldKeymap,
                ...completionKeymap,
                ...lintKeymap,
              ]),
            ),
          ]
        : [keymap.of(withoutReserved(searchKeymap))]),
      options.onSave
        ? keymap.of([
            {
              key: "Mod-s",
              run: (v) => {
                options.onSave?.(v.state.doc.toString())
                return true
              },
              preventDefault: true,
            },
          ])
        : [],
      options.placeholder ? placeholder(options.placeholder) : [],
      options.grow || options.maxHeight !== undefined
        ? EditorView.theme({
            "&.cm-editor": {
              height: "auto",
              ...(options.maxHeight !== undefined
                ? { maxHeight: typeof options.maxHeight === "number" ? `${options.maxHeight}px` : options.maxHeight }
                : {}),
            },
            ".cm-scroller": { overflow: "auto" },
          })
        : [],
      EditorView.updateListener.of((u) => {
        if (u.docChanged) options.onChange?.(u.state.doc.toString())
      }),
    ],
  })
  const view = new EditorView({ state, parent: mount })

  let destroyed = false
  const loadInto = async (path?: string, lang?: string) => {
    const support = await loadLanguage(path, lang)
    if (!destroyed) view.dispatch({ effects: language.reconfigure(support ?? []) })
  }
  const attachable = { view, slot: server, path: options.path, language: () => id }
  const tracking = track(attachable)
  const ready = loadInto(options.path, options.language)

  const selection = () => {
    const r = view.state.selection.main
    return r.empty ? "" : view.state.sliceDoc(r.from, r.to)
  }
  const isReadOnly = () => view.state.readOnly
  const can = (capability: string) => offers(view, capability)
  const act = (command: (v: EditorView) => boolean) => () => {
    view.focus()
    command(view)
  }
  const commands: Record<CodeAction, (v: EditorView) => boolean> = {
    selectAll: (v) => {
      v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } })
      return true
    },
    find: openSearchPanel,
    format: formatDocument,
    rename: renameSymbol,
    definition: jumpToDefinition,
    references: findReferences,
  }

  return {
    ready,
    value: () => view.state.doc.toString(),
    setValue(value) {
      if (value !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
    },
    setReadOnly: (ro) => view.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(ro || !!options.view)) }),
    setOptions(o) {
      const effects = []
      if (o.wordWrap !== undefined) effects.push(wrap.reconfigure(o.wordWrap === "on" ? EditorView.lineWrapping : []))
      if (o.lineNumbers !== undefined)
        effects.push(numbers.reconfigure(o.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []))
      if (o.tabSize !== undefined)
        effects.push(indent.reconfigure([EditorState.tabSize.of(o.tabSize), indentUnit.of(" ".repeat(o.tabSize))]))
      if (effects.length) view.dispatch({ effects })
    },
    setLanguage(lang) {
      id = lang
      void loadInto(options.path, lang).then(() => !destroyed && refresh(attachable))
    },
    focus: () => view.focus(),
    layout: () => view.requestMeasure(),
    menu(): CodeMenuItem[] {
      const hasSelection = selection() !== ""
      const writable = !isReadOnly()
      return [
        {
          label: "Cut",
          disabled: !hasSelection || !writable,
          run: () => {
            void navigator.clipboard?.writeText(selection())
            view.focus()
            view.dispatch(view.state.replaceSelection(""))
          },
        },
        { label: "Copy", disabled: !hasSelection, run: () => void navigator.clipboard?.writeText(selection()) },
        {
          label: "Paste",
          disabled: !writable,
          run: () => {
            view.focus()
            void navigator.clipboard?.readText().then((text) => view.dispatch(view.state.replaceSelection(text)))
          },
        },
        { label: "Select all", run: act(commands.selectAll) },
        { label: "Go to definition", disabled: !can("definitionProvider"), run: act(commands.definition) },
        { label: "Find references", disabled: !can("referencesProvider"), run: act(commands.references) },
        { label: "Rename symbol", disabled: !can("renameProvider") || !writable, run: act(commands.rename) },
        {
          label: "Format document",
          disabled: !can("documentFormattingProvider") || !writable,
          run: act(commands.format),
        },
        { label: "Find", run: act(commands.find) },
      ]
    },
    run: (action) => void commands[action](view),
    destroy() {
      destroyed = true
      tracking()
      view.destroy()
    },
  }
}

export async function createEditor(mount: HTMLElement, options: CodeOptions): Promise<EditorHandle> {
  const editor = openEditor(mount, options)
  await editor.ready
  return editor
}
