// The files a message being written carries: each is uploaded as a blob when it is chosen, so a send has to wait for
// the uploads still running, and what finishes after the composer was cleared (or closed) belongs to nobody.

import type { ComposerAttachment } from "@crow/ui/composer"
import { useEffect, useRef, useState } from "react"

/** A file of the draft: the blob it was uploaded as, and for an image a preview drawn from the file itself. */
export type DraftFile = ComposerAttachment & { blob: string }

const release = (list: readonly DraftFile[]) => {
  for (const f of list) if (f.preview) URL.revokeObjectURL(f.preview)
}

export interface DraftFiles {
  /** The files uploaded so far. */
  files: DraftFile[]
  /** Whether the draft has room for another file; `add` also counts the uploads still running. */
  room: boolean
  /** Uploads these files, as many as there is room for. */
  add(list: File[]): void
  remove(id: string): void
  /** Resolves once the uploads running now have finished, so a send sees every file it was given. */
  settled(): Promise<void>
  /** The files as they are now, not as the last render saw them. */
  current(): readonly DraftFile[]
  /** Drops the files and anything still uploading. */
  clear(): void
}

/**
 * The files of a draft. `put` uploads one and answers its blob id; `failed` hears of a file that couldn't be. The limit
 * is checked against what is kept plus what is uploading, at the moment a file is taken, so two quick choices can't both
 * count the same room.
 */
export function useDraftFiles(o: { max: number; put(f: File): Promise<string>; failed(f: File, e: unknown): void }): DraftFiles {
  const [files, setFiles] = useState<DraftFile[]>([])
  const kept = useRef<DraftFile[]>([])
  // Files kept and files being uploaded: the room that is taken.
  const taken = useRef(0)
  const flying = useRef(new Set<Promise<void>>())
  // Bumped by clear and on unmount: an upload that finishes after that is not added.
  const epoch = useRef(0)
  const opts = useRef(o)
  opts.current = o

  const set = (next: DraftFile[]) => {
    kept.current = next
    setFiles(next)
  }
  const clear = () => {
    epoch.current++
    release(kept.current)
    taken.current = 0
    set([])
  }
  useEffect(
    () => () => {
      epoch.current++
      release(kept.current)
    },
    [],
  )

  const upload = async (list: File[], mine: number) => {
    for (const f of list) {
      try {
        const blob = await opts.current.put(f)
        if (mine !== epoch.current) return
        const image = f.type.startsWith("image/")
        set([
          ...kept.current,
          { id: blob, blob, name: f.name, kind: image ? "image" : "file", ...(image ? { preview: URL.createObjectURL(f) } : {}) },
        ])
      } catch (e) {
        if (mine !== epoch.current) return
        taken.current--
        opts.current.failed(f, e)
      }
    }
  }

  return {
    files,
    room: files.length < o.max,
    add(list) {
      const take = list.slice(0, Math.max(0, opts.current.max - taken.current))
      if (!take.length) return
      taken.current += take.length
      const p = upload(take, epoch.current).finally(() => flying.current.delete(p))
      flying.current.add(p)
    },
    remove(id) {
      const gone = kept.current.find((f) => f.id === id)
      if (!gone) return
      release([gone])
      taken.current--
      set(kept.current.filter((f) => f.id !== id))
    },
    settled: async () => {
      while (flying.current.size) await Promise.all([...flying.current])
    },
    current: () => kept.current,
    clear,
  }
}
