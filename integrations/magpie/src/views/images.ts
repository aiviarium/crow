// Images for a rich-text field: chosen, pasted or dropped files are kept as blobs (/blobs/<id>) and drawn from blob:
// URLs. Images by address remain for hubs that keep no blobs.

import type { Api } from "@crow/console/api"
import type { Ctx } from "../ctx"
import type { ImageChoice, ImageSource } from "../editor/api"

/** What an image may be, as the field draws it. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"]
export const MAX_IMAGE = 10 << 20

const urls = new Map<string, Promise<string | undefined>>()

/** A blob: URL of a kept image, or undefined when it can't be read or isn't an image the field draws. */
export function imageUrl(api: Api, id: string): Promise<string | undefined> {
  let p = urls.get(id)
  if (!p) {
    p = (async () => {
      const info = await api.blobs.get(id)
      const type = info.contentType.toLowerCase()
      if (!IMAGE_TYPES.includes(type) || info.size > MAX_IMAGE) return undefined
      const data = await api.blobs.read(id)
      return URL.createObjectURL(new Blob([new Uint8Array(data)], { type }))
    })().catch(() => {
      urls.delete(id)
      return undefined
    })
    urls.set(id, p)
  }
  return p
}

/** The largest file a document keeps. */
export const MAX_FILE = 100 << 20

const fileUrls = new Map<string, Promise<string | undefined>>()

/** A blob: URL to download a kept file of any kind, or undefined when it can't be read. */
export function fileUrl(api: Api, id: string): Promise<string | undefined> {
  let p = fileUrls.get(id)
  if (!p) {
    p = (async () => {
      const info = await api.blobs.get(id)
      const data = await api.blobs.read(id)
      return URL.createObjectURL(new Blob([new Uint8Array(data)], { type: info.contentType || "application/octet-stream" }))
    })().catch(() => {
      fileUrls.delete(id)
      return undefined
    })
    fileUrls.set(id, p)
  }
  return p
}

/** Why a file can't be an image in a field, or undefined when it can. */
export function imageProblem(f: { type: string; size: number }): string | undefined {
  if (!IMAGE_TYPES.includes(f.type.toLowerCase())) return "An image is a PNG, JPEG, WebP or GIF file"
  if (f.size > MAX_IMAGE) return "An image is at most 10 MB"
  return undefined
}

/** The image a kept blob is, as a field's Markdown writes it. */
export const blobImage = (id: string, name: string): ImageChoice => ({
  src: `/blobs/${id}`,
  alt: name.replace(/\.[^.]+$/, ""),
  blob: `blob://${id}`,
})

/** Images for a field, and with `files` any file as a file block, kept as blobs where the hub keeps them. */
export function imageSource(ctx: Ctx, opts: { files?: boolean } = {}): ImageSource {
  const byAddress: ImageSource = {
    async pick() {
      const src = await ctx.ui.prompt({
        title: "Add an image",
        field: { key: "src", kind: "text", title: "Address", required: true, placeholder: "https://", mono: true },
        confirm: "Add",
      })
      return typeof src === "string" && src.trim() ? { src: src.trim() } : undefined
    },
  }
  if (!ctx.api.has("magpie.blobs")) return byAddress
  return {
    ...byAddress,
    async upload(file) {
      const problem = imageProblem(file)
      if (problem) {
        ctx.ui.toast({ title: problem, tone: "danger" })
        return undefined
      }
      try {
        const blob = await ctx.api.blobs.put(file.name, file.type.toLowerCase(), new Uint8Array(await file.arrayBuffer()))
        return blobImage(blob.id, file.name)
      } catch (e) {
        ctx.ui.toast({ title: "The image wasn't saved", description: e instanceof Error ? e.message : String(e), tone: "danger" })
        return undefined
      }
    },
    resolve: (blob) => imageUrl(ctx.api, blob.replace(/^blob:\/\//, "")),
    ...(opts.files
      ? {
          async uploadFile(file: File) {
            if (file.size > MAX_FILE) {
              ctx.ui.toast({ title: "A file is at most 100 MB", tone: "danger" })
              return undefined
            }
            try {
              const type = file.type.toLowerCase() || "application/octet-stream"
              const blob = await ctx.api.blobs.put(file.name, type, new Uint8Array(await file.arrayBuffer()))
              return { src: `/blobs/${blob.id}`, name: file.name, blob: `blob://${blob.id}`, size: file.size, mime: type }
            } catch (e) {
              ctx.ui.toast({
                title: "The file wasn't saved",
                description: e instanceof Error ? e.message : String(e),
                tone: "danger",
              })
              return undefined
            }
          },
          resolveFile: (blob: string) => fileUrl(ctx.api, blob.replace(/^blob:\/\//, "")),
        }
      : {}),
  }
}
