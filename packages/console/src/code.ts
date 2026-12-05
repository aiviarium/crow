// Ids and types of the code module, so the console can use it without bundling the editor stack.

export type {
  CodeAction,
  CodeMenuItem,
  CodeModule,
  CodeOptions,
  CodeSettings,
  DiffEditor,
  DiffOptions,
  EditorHandle as CodeEditor,
  LanguageServer,
  LanguageServerConfig,
  LspChannel,
} from "@crow/ui/code"

/** The code module's id, next to the console module's (rookery.console.web → rookery.console.code). */
export const codeModuleId = (consoleModuleId: string) => consoleModuleId.replace(/\.web$/, ".code")

/** The capability key the code module provides under, for its facet (with any peer prefix). */
export const codeKey = (facet: string) => `${facet}.code`
