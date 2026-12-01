// @crow/ui: Crow's parts (crow.*@1) on Sparrow's kit. Importing it registers every part's default layer on the
// page's UI root; a shell may override any of them (Sparrow's docs/ui.md 2).

export * from "./assistant"
export * from "./board"
export * from "./chat"
export * from "./code"
export * from "./composer"
export * from "./dictation"
export { crow, part } from "./part"
export { CROW_CSS, ensureCrowStyles } from "./styles"
export * from "./widgets"
