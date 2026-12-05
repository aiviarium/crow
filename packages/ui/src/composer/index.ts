// The composer: crow.composer@1 and crow.composer-attachments@1, with the editor and trigger logic they are built on.

export { type ComposerEditor, createComposerEditor } from "./adapter"
export {
  Composer,
  type ComposerAttachment,
  ComposerAttachments,
  type ComposerAttachmentsProps,
  type ComposerItem,
  type ComposerProps,
  type ComposerSubmit,
} from "./Composer"
export {
  CHIP,
  type ChipArt,
  type ChipKind,
  type ComposerChip,
  type ComposerSegment,
  type ComposerText,
  type ComposerValue,
  cleanPlainText,
  createHistory,
  flatEdit,
  flatOfSegments,
  type History,
  type HistoryEntry,
  isBlank as isComposerBlank,
  normalizeSegments,
  sameSegments,
  segmentsToText as composerText,
} from "./editor"
export { ComposerOptions, type ComposerOptionsProps, type ComposerSetting } from "./options"
export {
  type ActiveTrigger,
  filterItems,
  findTrigger,
  type Match as ComposerMatch,
  type Matchable,
  type TriggerChar,
  tabsOf,
  triggerRule,
} from "./triggers"
