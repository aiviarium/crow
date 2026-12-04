// What the composer sends beyond text: files of the checkout mentioned with `@`, and files attached, as the prompt of
// Sessions.prompt takes them (context and attachments). The checkout is read through the host's provider, so a
// mention works wherever one serves the folder.

import type { AttachmentInput, ContextRef, Feature, Prompt, Provider } from "@aiviarium/parrot-api"
import type { ComposerAttachment, ComposerItem, ComposerValue } from "@crow/ui"
import type { TreeEntry, Vcs } from "./host"
import { can } from "./providers"

/** The most a mentioned file adds to a prompt: what a person would paste, not a whole log. */
export const MENTION_BYTES = 64 * 1024

/** The most files and folders a mention menu lists. */
export const MENTION_LIST = 40

/** The most a message carries as attachments, in bytes: a prompt travels as one message. */
export const ATTACH_BYTES = 8 * 1024 * 1024

/** A file's folder in a typed mention, and what is typed of its name: "src/ut" is "src" and "ut". */
export function splitQuery(query: string): { dir: string; name: string } {
  const i = query.lastIndexOf("/")
  return i < 0 ? { dir: "", name: query } : { dir: query.slice(0, i), name: query.slice(i + 1) }
}

/** The menu rows for a folder's entries: folders first, each named by its path from the checkout's root. */
export function mentionItems(entries: readonly TreeEntry[]): ComposerItem[] {
  return [...entries]
    .filter((e) => e.kind === "file" || e.kind === "folder")
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1))
    .slice(0, MENTION_LIST)
    .map((e) => ({
      id: e.path,
      label: e.kind === "folder" ? `${e.path}/` : e.path,
      kind: e.kind === "folder" ? "folder" : "file",
      icon: e.kind === "folder" ? "folder" : "file",
      group: e.kind === "folder" ? "Folders" : "Files",
    }))
}

const decoder = new TextDecoder("utf-8", { fatal: false })

/** The text a mention adds: a file's start, or a folder's entries; nothing for a file that isn't text. */
export async function contextOf(
  vcs: Vcs,
  repo: string,
  path: string,
  kind: "file" | "folder" | undefined,
): Promise<ContextRef | undefined> {
  const uri = `file://${repo.replace(/\/+$/, "")}/${path.replace(/\/+$/, "")}`
  if (kind === "folder") {
    const entries = await vcs.tree(repo, path.replace(/\/+$/, ""))
    return { uri, title: path, text: entries.map((e) => (e.kind === "folder" ? `${e.name}/` : e.name)).join("\n") }
  }
  const f = await vcs.read(repo, path, MENTION_BYTES)
  if (f.binary) return undefined
  const text = decoder.decode(f.data)
  return { uri, title: path, text: f.truncated ? `${text}\n…` : text }
}

/** The `@` chips of a written value, in order and once each. */
export function mentionsOf(value: ComposerValue): { id: string; kind?: string }[] {
  const seen = new Set<string>()
  const out: { id: string; kind?: string }[] = []
  for (const s of value) {
    if (s.type !== "chip" || s.trigger !== "@" || seen.has(s.id)) continue
    seen.add(s.id)
    out.push({ id: s.id, kind: s.kind })
  }
  return out
}

/** A file picked or dropped, kept until it is sent. */
export interface Attached {
  id: string
  file: File
  /** An object URL for an image's thumbnail. */
  preview?: string
}

/** Which of the agent's prompt features a file needs: images and other files are separate. */
export const featureOf = (f: Pick<File, "type">): Feature => (f.type.startsWith("image/") ? "images" : "files")

/** Whether the agent takes this file, and why not otherwise. */
export function takes(p: Provider | undefined, f: Pick<File, "type" | "name">): string | undefined {
  if (!p) return "The agent isn't known yet"
  return can(p, featureOf(f)) ? undefined : `${p.label} takes no ${featureOf(f) === "images" ? "images" : "files"}`
}

export function attachmentChip(a: Attached): ComposerAttachment {
  const image = a.file.type.startsWith("image/")
  return { id: a.id, name: a.file.name, kind: image ? "image" : "file", icon: image ? "image" : "file", preview: a.preview }
}

/** The files as the prompt carries them. */
export async function attachmentInputs(list: readonly Attached[]): Promise<AttachmentInput[]> {
  return Promise.all(
    list.map(async (a) => ({
      name: a.file.name,
      contentType: a.file.type || "application/octet-stream",
      data: new Uint8Array(await a.file.arrayBuffer()),
    })),
  )
}

/** Whether the files together fit a prompt. */
export const withinLimit = (list: readonly Pick<Attached, "file">[]) => list.reduce((n, a) => n + a.file.size, 0) <= ATTACH_BYTES

/** The prompt to send: the text, and what it carries when it carries anything. */
export function promptOf(text: string, context: ContextRef[], attachments: AttachmentInput[]): Prompt {
  return {
    text,
    ...(context.length ? { context } : {}),
    ...(attachments.length ? { attachments } : {}),
  }
}
