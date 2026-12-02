// Monaco's workers, embedded as text and started from a Blob: the module is a single file the hub serves.

import editorWorker from "rk-worker:editor"
import textmateWorker from "rk-worker:textmate"

interface Environment {
  getWorkerUrl?: (id: string, label: string) => string | undefined
  getWorkerOptions?: (id: string, label: string) => WorkerOptions | undefined
}

const urls = new Map<string, string>()

function blobUrl(name: string, source: string): string {
  let url = urls.get(name)
  if (!url) {
    url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
    urls.set(name, url)
  }
  return url
}

/** Hands monaco-languageclient's wrapper the workers to use. */
export function workerFactory(): void {
  const env = (globalThis as unknown as { MonacoEnvironment: Environment }).MonacoEnvironment
  env.getWorkerUrl = (_id, label) => {
    if (label === "editorWorkerService") return blobUrl("editor", editorWorker)
    if (label === "TextMateWorker") return blobUrl("textmate", textmateWorker)
    return undefined
  }
  env.getWorkerOptions = () => ({ type: "module" })
}
