// Monaco's theme from the --sp-* tokens as they compute where the editor sits, so it follows light, dark and restyles.
// Imports nothing from Monaco.

/** A CSS colour as #rrggbb, or #rrggbbaa when it is not opaque. */
export function hex(css: string): string | undefined {
  const m = /^(?:rgba?\(|color\(srgb\s+)([^)]*)\)$/.exec(css.trim())
  if (!m?.[1]) return undefined
  const [parts, alpha] = m[1].split("/")
  const nums = (parts ?? "").split(/[\s,]+/).filter(Boolean)
  if (nums.length < 3) return undefined
  const unit = !/^rgb/i.test(css.trim())
  const ch = nums.slice(0, 3).map((n) => {
    const v = Number.parseFloat(n)
    return Math.max(0, Math.min(255, Math.round(unit ? v * 255 : v)))
  })
  let a = 1
  const aText = alpha?.trim() ?? nums[3]
  if (aText !== undefined) a = aText.endsWith("%") ? Number.parseFloat(aText) / 100 : Number.parseFloat(aText)
  if (Number.isNaN(a) || ch.some(Number.isNaN)) return undefined
  const h = (n: number) => n.toString(16).padStart(2, "0")
  const out = `#${ch.map(h).join("")}`
  return a >= 1 ? out : `${out}${h(Math.round(Math.max(0, a) * 255))}`
}

/** Resolves a CSS expression (var(--sp-text), color-mix(...)) to the colour it computes to where the editor is. */
export type Read = (expr: string) => string

const t = (name: string) => `var(--sp-${name})`
const mix = (name: string, pct: number) => `color-mix(in srgb, var(--sp-${name}) ${pct}%, transparent)`
/** A token laid over the surface, opaque: for what Monaco draws over text (a sticky line under the pointer). */
const over = (name: string, pct: number) => `color-mix(in srgb, var(--sp-${name}) ${pct}%, var(--sp-surface))`

/** Whether the surface the editor sits on is dark, from its colour: a hub's restyle may change it without the scheme. */
export function darkSurface(read: Read): boolean | undefined {
  const h = hex(read(t("surface")))
  if (!h) return undefined
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.5
}

/** The workbench colours, as VS Code names them, from Sparrow's tokens. */
export function workbenchColors(read: Read): Record<string, string> {
  // No colour is what a browser computes "transparent" to: VS Code takes only hex.
  const none = hex(read("transparent")) ?? ""
  const c = (expr: string) => hex(read(expr)) ?? none
  const bg = c(t("surface"))
  const widget = c(t("raised"))
  const line = c(t("line"))
  // Every colour Monaco draws where it can be seen is set here, so none comes from the base theme (a light one's
  // sticky lines and sliders are near white on a dark page).
  return {
    focusBorder: c(t("accent-text")),
    contrastBorder: none,
    "widget.border": line,
    "icon.foreground": c(t("text-2")),
    "sash.hoverBorder": c(t("accent")),
    "toolbar.hoverBackground": c(t("hover")),
    "toolbar.activeBackground": c(t("active")),
    "progressBar.background": c(t("accent")),
    "textLink.foreground": c(t("accent-text")),
    "textLink.activeForeground": c(t("accent-text")),
    "textCodeBlock.background": c(t("hover")),
    "textPreformat.foreground": c(t("text")),
    "textBlockQuote.background": c(t("hover")),
    "textBlockQuote.border": line,
    foreground: c(t("text")),
    descriptionForeground: c(t("text-3")),
    errorForeground: c(t("danger")),
    "editor.background": bg,
    "editor.foreground": c(t("text")),
    "editorLineNumber.foreground": c(t("text-4")),
    "editorLineNumber.activeForeground": c(t("text-2")),
    "editor.lineHighlightBackground": c(t("hover")),
    "editor.lineHighlightBorder": none,
    "editor.selectionBackground": c(t("selection")),
    "editor.inactiveSelectionBackground": c(t("active")),
    "editor.selectionHighlightBackground": c(t("active")),
    "editor.wordHighlightBackground": c(t("active")),
    "editor.wordHighlightStrongBackground": c(t("active")),
    "editor.findMatchBackground": c(mix("accent", 35)),
    "editor.findMatchHighlightBackground": c(mix("accent", 18)),
    "editor.findRangeHighlightBackground": c(t("hover")),
    "editor.hoverHighlightBackground": c(t("hover")),
    "editor.rangeHighlightBackground": c(t("hover")),
    "editorCursor.foreground": c(t("accent-text")),
    "editorWhitespace.foreground": c(t("line")),
    "editorIndentGuide.background1": c(t("line-faint")),
    "editorIndentGuide.activeBackground1": c(t("line-strong")),
    "editorRuler.foreground": c(t("line")),
    "editorBracketMatch.background": c(t("active")),
    "editorBracketMatch.border": c(t("line-strong")),
    "editorBracketHighlight.foreground1": c(t("hue-amber")),
    "editorBracketHighlight.foreground2": c(t("hue-orchid")),
    "editorBracketHighlight.foreground3": c(t("hue-sky")),
    "editorBracketHighlight.foreground4": c(t("hue-amber")),
    "editorBracketHighlight.foreground5": c(t("hue-orchid")),
    "editorBracketHighlight.foreground6": c(t("hue-sky")),
    "editorBracketHighlight.unexpectedBracket.foreground": c(t("danger")),
    "editorLink.activeForeground": c(t("accent-text")),
    "editorGutter.background": bg,
    "editorGutter.foldingControlForeground": c(t("text-3")),
    "editorLineNumber.dimmedForeground": c(t("text-4")),
    "editor.foldBackground": c(mix("accent", 8)),
    "editor.linkedEditingBackground": c(t("hover")),
    "editor.snippetTabstopHighlightBackground": c(t("active")),
    "editor.findMatchBorder": none,
    "editor.findMatchHighlightBorder": none,
    "editor.findRangeHighlightBorder": none,
    "editor.selectionHighlightBorder": none,
    "editor.wordHighlightBorder": none,
    "editor.wordHighlightStrongBorder": none,
    "editorGhostText.foreground": c(t("text-4")),
    "editorCodeLens.foreground": c(t("text-3")),
    "editorInlayHint.background": c(t("hover")),
    "editorInlayHint.foreground": c(t("text-3")),
    "editorLightBulb.foreground": c(t("warn")),
    "editorLightBulbAutoFix.foreground": c(t("accent-text")),
    "editorStickyScroll.background": bg,
    "editorStickyScrollGutter.background": bg,
    "editorStickyScrollHover.background": c(over("text", 6)),
    "editorStickyScroll.border": line,
    "editorStickyScroll.shadow": none,
    "editorOverviewRuler.background": bg,
    "editorOverviewRuler.findMatchForeground": c(mix("accent", 70)),
    "editorOverviewRuler.rangeHighlightForeground": c(mix("accent", 40)),
    "editorOverviewRuler.selectionHighlightForeground": c(mix("accent", 50)),
    "editorOverviewRuler.wordHighlightForeground": c(mix("accent", 50)),
    "editorOverviewRuler.wordHighlightStrongForeground": c(mix("accent", 60)),
    "editorOverviewRuler.bracketMatchForeground": c(t("line-strong")),
    "editorOverviewRuler.errorForeground": c(t("danger")),
    "editorOverviewRuler.warningForeground": c(t("warn")),
    "editorOverviewRuler.infoForeground": c(t("info")),
    "editorOverviewRuler.modifiedForeground": c(t("info")),
    "editorOverviewRuler.addedForeground": c(t("ok")),
    "editorOverviewRuler.deletedForeground": c(t("danger")),
    "editorOverviewRuler.border": none,
    "editorError.foreground": c(t("danger")),
    "editorWarning.foreground": c(t("warn")),
    "editorInfo.foreground": c(t("info")),
    "editorHint.foreground": c(t("text-3")),
    "editorWidget.background": widget,
    "editorWidget.foreground": c(t("text")),
    "editorWidget.border": line,
    "editorWidget.resizeBorder": c(t("accent")),
    "editorMarkerNavigation.background": widget,
    "editorMarkerNavigationError.background": c(t("danger")),
    "editorMarkerNavigationWarning.background": c(t("warn")),
    "editorMarkerNavigationInfo.background": c(t("info")),
    "editorActionList.background": widget,
    "editorActionList.foreground": c(t("text")),
    "editorActionList.focusBackground": c(t("active")),
    "editorActionList.focusForeground": c(t("text")),
    "editorSuggestWidget.background": widget,
    "editorSuggestWidget.border": line,
    "editorSuggestWidget.foreground": c(t("text")),
    "editorSuggestWidget.selectedBackground": c(t("active")),
    "editorSuggestWidget.highlightForeground": c(t("accent-text")),
    "editorSuggestWidget.focusHighlightForeground": c(t("accent-text")),
    "editorSuggestWidget.selectedForeground": c(t("text")),
    "editorSuggestWidget.selectedIconForeground": c(t("text")),
    "editorHoverWidget.background": widget,
    "editorHoverWidget.border": line,
    "editorHoverWidget.foreground": c(t("text")),
    "editorHoverWidget.statusBarBackground": c(t("hover")),
    "editorHoverWidget.highlightForeground": c(t("accent-text")),
    "list.hoverBackground": c(t("hover")),
    "list.activeSelectionBackground": c(t("active")),
    "list.activeSelectionForeground": c(t("text")),
    "list.inactiveSelectionBackground": c(t("active")),
    "list.focusBackground": c(t("active")),
    "list.highlightForeground": c(t("accent-text")),
    "list.activeSelectionIconForeground": c(t("text")),
    "list.focusForeground": c(t("text")),
    "list.focusOutline": none,
    "list.inactiveFocusOutline": none,
    "list.focusHighlightForeground": c(t("accent-text")),
    "quickInput.background": widget,
    "quickInput.foreground": c(t("text")),
    "quickInputList.focusBackground": c(t("active")),
    "quickInputList.focusForeground": c(t("text")),
    "quickInputTitle.background": widget,
    "pickerGroup.border": line,
    "pickerGroup.foreground": c(t("accent-text")),
    "keybindingLabel.background": c(t("hover")),
    "keybindingLabel.foreground": c(t("text")),
    "keybindingLabel.border": line,
    "keybindingLabel.bottomBorder": line,
    "input.background": c(t("field")),
    "input.foreground": c(t("text")),
    "input.border": c(t("line-strong")),
    "input.placeholderForeground": c(t("text-3")),
    "inputOption.activeBorder": c(t("accent")),
    "inputOption.activeBackground": c(mix("accent", 18)),
    "inputOption.activeForeground": c(t("text")),
    "inputOption.hoverBackground": c(t("hover")),
    "inputValidation.errorBackground": widget,
    "inputValidation.errorBorder": c(t("danger")),
    "inputValidation.warningBackground": widget,
    "inputValidation.warningBorder": c(t("warn")),
    "inputValidation.infoBackground": widget,
    "inputValidation.infoBorder": c(t("info")),
    "checkbox.background": c(t("field")),
    "checkbox.foreground": c(t("text")),
    "checkbox.border": c(t("line-strong")),
    "dropdown.background": widget,
    "dropdown.foreground": c(t("text")),
    "dropdown.border": line,
    "button.background": c(t("accent")),
    "button.foreground": c(t("on-accent")),
    "button.hoverBackground": c(t("accent")),
    "button.secondaryBackground": c(t("raised")),
    "button.secondaryForeground": c(t("text")),
    "button.secondaryHoverBackground": c(t("hover")),
    "scrollbar.shadow": none,
    "scrollbarSlider.background": c(t("line")),
    "scrollbarSlider.hoverBackground": c(t("line-strong")),
    "scrollbarSlider.activeBackground": c(t("line-strong")),
    "minimap.background": bg,
    "minimap.selectionHighlight": c(t("selection")),
    "minimapSlider.background": c(t("line")),
    "minimapSlider.hoverBackground": c(t("line-strong")),
    "minimapSlider.activeBackground": c(t("line-strong")),
    "diffEditor.insertedTextBackground": c(mix("ok", 18)),
    "diffEditor.insertedLineBackground": c(mix("ok", 10)),
    "diffEditor.removedTextBackground": c(mix("danger", 18)),
    "diffEditor.removedLineBackground": c(mix("danger", 10)),
    "diffEditor.border": line,
    "diffEditor.diagonalFill": c(t("line-faint")),
    "peekView.border": c(t("line-strong")),
    "peekViewEditor.background": bg,
    "peekViewResult.background": widget,
    "peekViewTitle.background": widget,
    "menu.background": widget,
    "menu.foreground": c(t("text")),
    "menu.selectionBackground": c(t("active")),
    "menu.border": line,
    "menu.selectionForeground": c(t("text")),
    "menu.separatorBackground": line,
    "widget.shadow": none,
    "badge.background": c(t("accent")),
    "badge.foreground": c(t("on-accent")),
  }
}

export interface TokenRule {
  scope: string[]
  settings: { foreground: string; fontStyle?: string }
}

/** TextMate scope rules for the syntax tokens: keywords, strings, functions, types, numbers, comments, punctuation. */
export function tokenRules(read: Read): TokenRule[] {
  const c = (name: string) => hex(read(t(name))) ?? hex(read("canvastext")) ?? ""
  const rule = (name: string, scope: string[], fontStyle?: string): TokenRule => ({
    scope,
    settings: { foreground: c(name), ...(fontStyle ? { fontStyle } : {}) },
  })
  return [
    rule("syn-k", [
      "keyword",
      "keyword.control",
      "keyword.operator.new",
      "keyword.operator.expression",
      "storage",
      "storage.modifier",
      "storage.type.function",
      "variable.language",
      "constant.language",
    ]),
    rule("syn-s", [
      "string",
      "string.quoted",
      "string.template",
      "string.regexp",
      "constant.character.escape",
      "markup.inline.raw",
      "punctuation.definition.string",
    ]),
    rule("syn-f", [
      "entity.name.function",
      "support.function",
      "meta.function-call",
      "entity.name.tag",
      "markup.heading",
      "entity.name.section",
    ]),
    rule("syn-t", [
      "entity.name.type",
      "entity.name.class",
      "entity.other.inherited-class",
      "support.type",
      "support.class",
      "storage.type",
      "meta.type",
    ]),
    rule("syn-n", ["constant.numeric", "constant", "constant.other", "support.constant", "variable.other.constant"]),
    rule("syn-c", ["comment", "punctuation.definition.comment"], "italic"),
    rule("syn-p", ["punctuation", "meta.brace", "keyword.operator", "meta.delimiter"]),
    rule("text", ["variable", "meta.definition.variable", "meta.var.expr", "source"]),
    rule("text-2", [
      "variable.other.property",
      "support.type.property-name",
      "entity.other.attribute-name",
      "meta.object-literal.key",
    ]),
  ]
}

/** The configuration for the theme: the base theme picks the light or dark defaults, the tokens go on top. */
export function themeConfiguration(read: Read, dark: boolean): Record<string, unknown> {
  return {
    "workbench.colorTheme": dark ? "Dark Modern" : "Light Modern",
    "workbench.colorCustomizations": workbenchColors(read),
    "editor.tokenColorCustomizations": { textMateRules: tokenRules(read) },
    "editor.semanticHighlighting.enabled": false,
  }
}
