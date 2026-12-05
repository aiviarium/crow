// The editor's look, from the kit's tokens: the colours are var() references, so the editor follows the page's theme
// and a hub's changes with no script watching them.

import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import type { Extension } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { tags as t } from "@lezer/highlight"

const mono = "var(--sp-mono)"

// The tooltips' container carries the theme's classes too, so the editor's own box is addressed as .cm-editor.
const view = EditorView.theme({
  "&.cm-editor": {
    color: "var(--sp-text)",
    backgroundColor: "var(--sp-layer-field)",
    fontFamily: mono,
    fontSize: "var(--sp-fs-label)",
    height: "100%",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: mono, lineHeight: "var(--sp-lh-body)", fontVariantLigatures: "none" },
  ".cm-content": { caretColor: "var(--sp-text)", padding: "8px 0" },
  ".cm-line": { padding: "0 12px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--sp-text)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--sp-selection)",
  },
  ".cm-activeLine": { backgroundColor: "var(--sp-hover)" },
  ".cm-selectionMatch": { backgroundColor: "var(--sp-active)" },
  "&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket": {
    backgroundColor: "var(--sp-active)",
    outline: "1px solid var(--sp-line-strong)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--sp-layer-field)",
    color: "var(--sp-text-4)",
    border: "none",
  },
  ".cm-gutterElement": { padding: "0 8px 0 4px" },
  ".cm-activeLineGutter": { backgroundColor: "var(--sp-hover)", color: "var(--sp-text-2)" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--sp-active)",
    border: "none",
    color: "var(--sp-text-3)",
    padding: "0 6px",
    borderRadius: "var(--sp-radius-xs)",
  },
  ".cm-placeholder": { color: "var(--sp-text-4)" },
  ".cm-tooltip": {
    backgroundColor: "var(--sp-layer-3)",
    color: "var(--sp-text)",
    border: "1px solid var(--sp-line-strong)",
    borderRadius: "var(--sp-radius-md)",
    boxShadow: "0 8px 24px var(--sp-shadow-drop)",
    fontFamily: "var(--sp-font)",
    fontSize: "var(--sp-fs-small)",
    overflow: "hidden",
  },
  ".cm-tooltip .cm-tooltip-section:not(:first-child)": { borderTop: "1px solid var(--sp-line)" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: mono, maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--sp-active)", color: "var(--sp-text)" },
  ".cm-completionDetail": { color: "var(--sp-text-3)" },
  ".cm-completionMatchedText": { textDecoration: "none", color: "var(--sp-accent-text)", fontWeight: "600" },
  ".cm-lsp-documentation, .cm-lsp-signature-tooltip": { padding: "6px 10px", maxWidth: "480px" },
  ".cm-lsp-documentation pre, .cm-lsp-documentation code": { fontFamily: mono },
  ".cm-panels": { backgroundColor: "var(--sp-layer-2)", color: "var(--sp-text)", fontFamily: "var(--sp-font)" },
  ".cm-panels-top": { borderBottom: "1px solid var(--sp-line)" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--sp-line)" },
  ".cm-panel.cm-search": { padding: "6px 8px", fontSize: "var(--sp-fs-small)" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button": {
    fontFamily: "inherit",
    fontSize: "inherit",
    color: "var(--sp-text)",
    backgroundColor: "var(--sp-field)",
    border: "1px solid var(--sp-line)",
    borderRadius: "var(--sp-radius)",
    margin: "2px 4px 2px 0",
    padding: "2px 8px",
  },
  ".cm-panel.cm-search button": { backgroundImage: "none", backgroundColor: "var(--sp-raised)" },
  ".cm-panel.cm-search button:hover": { backgroundColor: "var(--sp-raised-hover)" },
  ".cm-panel.cm-search label": { color: "var(--sp-text-2)", marginRight: "8px" },
  ".cm-searchMatch": { backgroundColor: "var(--sp-warn-soft)", outline: "1px solid var(--sp-warn)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--sp-info-soft)", outline: "1px solid var(--sp-info)" },
  ".cm-diagnostic": { fontFamily: "var(--sp-font)", padding: "3px 8px" },
  ".cm-diagnostic-error": { borderLeft: "3px solid var(--sp-danger)" },
  ".cm-diagnostic-warning": { borderLeft: "3px solid var(--sp-warn)" },
  ".cm-diagnostic-info, .cm-diagnostic-hint": { borderLeft: "3px solid var(--sp-info)" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--sp-danger)" },
  ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy var(--sp-warn)" },
  ".cm-lintRange-info, .cm-lintRange-hint": { backgroundImage: "none", textDecoration: "underline wavy var(--sp-info)" },
  ".cm-lsp-reference-panel": { maxHeight: "30%", overflow: "auto", padding: "4px 8px" },
})

/** The kit's seven code colours (keyword, string, function, type, number, comment, punctuation) on the highlight tags. */
const highlight = HighlightStyle.define([
  {
    tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword],
    color: "var(--sp-syn-k)",
  },
  { tag: [t.string, t.special(t.string), t.regexp, t.escape, t.character, t.attributeValue], color: "var(--sp-syn-s)" },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName, t.labelName],
    color: "var(--sp-syn-f)",
  },
  { tag: [t.typeName, t.className, t.namespace, t.tagName, t.standard(t.typeName)], color: "var(--sp-syn-t)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.integer, t.float, t.unit, t.color], color: "var(--sp-syn-n)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--sp-syn-c)", fontStyle: "italic" },
  { tag: [t.punctuation, t.separator, t.bracket, t.operator, t.meta], color: "var(--sp-syn-p)" },
  { tag: t.heading, fontWeight: "600", color: "var(--sp-text)" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.link, color: "var(--sp-info)", textDecoration: "underline" },
  { tag: t.invalid, color: "var(--sp-danger)" },
])

/** The theme and the code colours. */
export const crowTheme: Extension = [view, syntaxHighlighting(highlight)]

const ok = "var(--sp-ok)"
const danger = "var(--sp-danger)"

/** What @codemirror/merge draws: the changed lines and words, the folded stretches, and the gaps of a patch. */
const diff = EditorView.theme({
  "&.cm-editor": { height: "auto" },
  ".cm-scroller": { overflow: "visible" },
  "&.cm-merge-a .cm-changedLine, .cm-deletedChunk": { backgroundColor: "var(--sp-danger-soft)" },
  "&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine, .cm-insertedLine": { backgroundColor: "var(--sp-ok-soft)" },
  "&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText": {
    background: `color-mix(in srgb, ${danger} 30%, transparent)`,
    borderRadius: "var(--sp-radius-2xs)",
  },
  "&.cm-merge-b .cm-changedText, .cm-insertedLine .cm-changedText": {
    background: `color-mix(in srgb, ${ok} 30%, transparent)`,
    borderRadius: "var(--sp-radius-2xs)",
  },
  "&.cm-merge-b .cm-deletedText": { background: `color-mix(in srgb, ${danger} 30%, transparent)` },
  ".cm-deletedChunk": { paddingLeft: "12px" },
  ".cm-changeGutter": { width: "3px", paddingLeft: "0" },
  "&.cm-merge-a .cm-changedLineGutter, .cm-deletedLineGutter": { background: danger },
  "&.cm-merge-b .cm-changedLineGutter, .cm-inlineChangedLineGutter": { background: ok },
  ".cm-collapsedLines": {
    padding: "0 12px",
    minHeight: "var(--sp-row-sm)",
    display: "flex",
    alignItems: "center",
    background: "var(--sp-layer-2)",
    color: "var(--sp-text-3)",
    fontFamily: "var(--sp-font)",
    fontSize: "var(--sp-fs-meta)",
    cursor: "pointer",
  },
  ".cm-collapsedLines:before, .cm-collapsedLines:after": { content: "none" },
  ".cm-collapsedLines:hover": { background: "var(--sp-hover)", color: "var(--sp-text-2)" },
  ".cr-cm-gap": {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    minHeight: "var(--sp-row-sm)",
    padding: "0 12px",
    background: "var(--sp-layer-2)",
    color: "var(--sp-text-3)",
    fontFamily: "var(--sp-font)",
    fontSize: "var(--sp-fs-meta)",
    whiteSpace: "nowrap",
  },
  ".cr-cm-gap__header": { color: "var(--sp-info)", fontFamily: mono },
  ".cm-gutterElement.cr-cm-picked, .cm-line.cr-cm-picked": { backgroundColor: "var(--sp-active)", color: "var(--sp-text)" },
  ".cm-lineNumbers .cm-gutterElement": { cursor: "pointer" },
})

/** The diff's additions to the editor's look. */
export const diffTheme: Extension = diff
