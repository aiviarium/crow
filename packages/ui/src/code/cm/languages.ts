// Languages by file name or id, loaded when first needed (@codemirror/language-data keeps each in its own chunk).

import { LanguageDescription, type LanguageSupport } from "@codemirror/language"
import { languages } from "@codemirror/language-data"

/** Language server ids that name a CodeMirror language by another word. */
const NAMES: Record<string, string> = {
  tsx: "TSX",
  jsx: "JSX",
  typescriptreact: "TSX",
  javascriptreact: "JSX",
  shellscript: "Shell",
  sh: "Shell",
  bash: "Shell",
  ts: "TypeScript",
  js: "JavaScript",
  py: "Python",
  rs: "Rust",
  md: "Markdown",
  yml: "YAML",
  plaintext: "",
  text: "",
}

/** The language ids language servers and the console use, by file extension; the rest come from the file's own name. */
const IDS: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescriptreact",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascriptreact",
  go: "go",
  rs: "rust",
  py: "python",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  html: "html",
  css: "css",
  sh: "shellscript",
  bash: "shellscript",
}

/** The description of the language of a file name, or of a language id. */
export function describe(path?: string, id?: string): LanguageDescription | null {
  if (id) {
    const named = NAMES[id.toLowerCase()]
    if (named === "") return null
    return LanguageDescription.matchLanguageName(languages, named ?? id, true)
  }
  const name = path?.slice(path.lastIndexOf("/") + 1)
  return name ? LanguageDescription.matchFilename(languages, name) : null
}

/** The id a language server knows the language of a file by: the explicit one, else from the extension. */
export function languageId(path?: string, id?: string): string {
  if (id) return id
  const name = path?.slice(path.lastIndexOf("/") + 1) ?? ""
  const dot = name.lastIndexOf(".")
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
  return IDS[ext] || ext || "plaintext"
}

/** Loads the language of a file or id, or resolves to nothing when CodeMirror has none. */
export async function loadLanguage(path?: string, id?: string): Promise<LanguageSupport | undefined> {
  const d = describe(path, id)
  if (!d) return undefined
  try {
    return await d.load()
  } catch {
    return undefined
  }
}
