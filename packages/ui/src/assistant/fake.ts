// A stand-in AiHandler for the playground and the tests: it streams a made-up answer word by word, and fails when the
// instruction says "fail", so every state of the assistant can be seen without a model.

import type { AiRequest } from "./types"

const TYPOS: Record<string, string> = { teh: "the", recieve: "receive", alot: "a lot", wich: "which", untill: "until" }

const sentenceCase = (s: string) => {
  const t = s.trim()
  if (!t) return t
  const c = t[0]?.toUpperCase() + t.slice(1)
  return /[.!?…]$/.test(c) ? c : `${c}.`
}

const fixTypos = (s: string) =>
  s.replace(/\b[A-Za-z]+\b/g, (w) => {
    const fix = TYPOS[w.toLowerCase()]
    if (!fix) return w
    return w[0] === w[0]?.toUpperCase() ? fix[0]?.toUpperCase() + fix.slice(1) : fix
  })

/** The made-up answer to a request. */
export function fakeAnswer(req: Pick<AiRequest, "action" | "instruction" | "selection">): string {
  const text = req.selection.trim()
  const words = text.split(/\s+/).filter(Boolean)
  switch (req.action) {
    case "improve":
      return sentenceCase(fixTypos(text).replace(/\b(very|really|just) /gi, ""))
    case "shorten":
      return sentenceCase(fixTypos(words.slice(0, Math.max(3, Math.ceil(words.length / 2))).join(" ")))
    case "longer":
      return `${sentenceCase(fixTypos(text))} It says the same thing at more length, with an example where one helps.`
    case "fix":
      return fixTypos(text)
    case "summarize":
      return `In short: ${words.slice(0, 10).join(" ")}${words.length > 10 ? "…" : ""}`
    case "translate":
      return fixTypos(text)
    case "continue":
      return " The assistant picks up where the text stops, in the same voice, and leaves it to you to keep it."
    default:
      return text
        ? `${sentenceCase(fixTypos(text))} (${req.instruction.replace(/[.\s]+$/, "")}.)`
        : `Here is some text, as asked: ${req.instruction.replace(/[.\s]+$/, "")}.`
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      clearTimeout(t)
      resolve()
    })
  })

/** Streams fakeAnswer a word at a time, `delay` ms apart; an instruction with "fail" in it fails halfway. */
export function fakeHandler(delay = 35) {
  return async function* (req: AiRequest): AsyncGenerator<string> {
    const answer = fakeAnswer(req)
    const parts = answer.match(/\s*\S+/g) ?? []
    const fail = /\bfail/i.test(req.instruction)
    for (const [i, part] of parts.entries()) {
      await sleep(delay, req.signal)
      if (req.signal.aborted) return
      if (fail && i >= 3) throw new Error("The model didn't answer. Try again in a moment.")
      yield part
    }
    if (fail) throw new Error("The model didn't answer. Try again in a moment.")
  }
}
