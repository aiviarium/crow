import { afterEach, describe, expect, test } from "bun:test"
import { cell, root, useCell } from "@crow/kit"
import { act } from "react"
import {
  ChatMedia,
  type ChatMediaItem,
  fileIcon,
  fileSizeText,
  fileTypeLabel,
  formatClock,
  gridLayout,
  MediaViewer,
  mediaRuns,
  stepIndex,
  swipeStep,
  waveBars,
} from "../src"
import { mount, press, tick } from "./util"

let mounted: Array<{ dispose: () => void }> = []
const track = <T extends { dispose: () => void }>(m: T): T => {
  mounted.push(m)
  return m
}
afterEach(() => {
  for (const m of mounted) m.dispose()
  mounted = []
})

const one = <T extends Element = HTMLElement>(sel: string, in_: ParentNode = document): T => {
  const el = in_.querySelector<T>(sel)
  if (!el) throw new Error(`no ${sel}`)
  return el
}
const all = <T extends Element = HTMLElement>(sel: string, in_: ParentNode = document): T[] => [...in_.querySelectorAll<T>(sel)]
const key = (el: Element | null, k: string) => {
  act(() => {
    el?.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))
  })
}

const image = (n: number, extra: Partial<ChatMediaItem> = {}): ChatMediaItem => ({
  kind: "image",
  src: `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" data-n="${n}"/>`,
  alt: `Image ${n}`,
  width: 800,
  height: 600,
  ...extra,
})
const images = (count: number) => Array.from({ length: count }, (_, i) => image(i + 1))
const tiles = () => all("[data-part=chat-media] .cr-media__tile")

describe("media helpers", () => {
  test("formatClock", () => {
    expect([0, 7, 205, 3729, -3, Number.NaN].map(formatClock)).toEqual(["0:00", "0:07", "3:25", "1:02:09", "0:00", "0:00"])
  })

  test("fileTypeLabel prefers the name's extension, then the MIME type", () => {
    expect(fileTypeLabel({ type: "application/pdf" })).toBe("PDF")
    expect(fileTypeLabel({ name: "archive.tar.gz" })).toBe("GZ")
    expect(fileTypeLabel({ type: "application/vnd.ms-excel" })).toBe("MS-EXCEL")
    expect(fileTypeLabel({ type: "application/x-zip+compressed" })).toBe("ZIP")
    expect(fileTypeLabel({ name: "README" })).toBeUndefined()
  })

  test("fileSizeText and fileIcon", () => {
    expect([900, 2_621_440, 184_320].map(fileSizeText)).toEqual(["900 B", "2.5 MB", "180 KB"])
    expect(fileIcon({ name: "a.zip" })).toBe("archive")
    expect(fileIcon({ type: "text/csv" })).toBe("chart-column")
    expect(fileIcon({ type: "application/pdf" })).toBe("file-text")
    expect(fileIcon({ name: "a.bin" })).toBe("file")
  })

  test("mediaRuns groups neighbouring images and lists the viewable ones", () => {
    const { runs, viewable } = mediaRuns([image(1), image(2, { pending: true }), { kind: "audio", src: "a" }, image(3)])
    expect(runs.map((r) => (r.kind === "images" ? r.items.map((i) => i.view) : r.item.kind))).toEqual([[0, -1], "audio", [1]])
    expect(viewable.map((v) => v.alt)).toEqual(["Image 1", "Image 3"])
    expect([1, 2, 3, 4, 9].map(gridLayout)).toEqual(["single", "pair", "three", "grid", "grid"])
  })

  test("waveBars is stable and in range", () => {
    const a = waveBars("clip")
    expect(a).toHaveLength(40)
    expect(waveBars("clip")).toEqual(a)
    expect(a.every((v) => v >= 0.2 && v <= 1)).toBe(true)
  })

  test("swipeStep and stepIndex", () => {
    expect(swipeStep(-120, 10)).toBe(1)
    expect(swipeStep(160, 0)).toBe(-1)
    expect(swipeStep(-20, 0)).toBe(0)
    expect(swipeStep(-60, 200)).toBe(0)
    expect(stepIndex(0, -1, 3)).toBe(0)
    expect(stepIndex(1, 1, 3)).toBe(2)
    expect(stepIndex(2, 1, 3)).toBe(2)
    expect(stepIndex(0, 1, 1)).toBe(0)
  })
})

describe("crow.chat-media@1 images", () => {
  test("is registered; one image is a single tile at its aspect ratio", () => {
    expect(root.parts.list().some((l) => l.name === "crow.chat-media@1")).toBe(true)
    track(mount(() => <ChatMedia items={[image(1, { width: 1280, height: 800 })]} />))
    expect(one(".cr-media__images").dataset.layout).toBe("single")
    expect(tiles()).toHaveLength(1)
    expect(tiles()[0]?.style.aspectRatio).toBe("1280 / 800")
    expect(one<HTMLImageElement>("[data-part=chat-media] img").alt).toBe("Image 1")
  })

  test("more than four show four, the last with +N; exactly four show none", () => {
    track(mount(() => <ChatMedia items={images(7)} />))
    expect(one(".cr-media__images").dataset.layout).toBe("grid")
    expect(tiles()).toHaveLength(4)
    expect(one(".cr-media__more").textContent).toBe("+3")
    expect(tiles()[3]?.getAttribute("aria-label")).toBe("Image 4, and 3 more")
    for (const m of mounted) m.dispose()
    mounted = []
    track(mount(() => <ChatMedia items={images(4)} />))
    expect(tiles()).toHaveLength(4)
    expect(all(".cr-media__more")).toHaveLength(0)
  })

  test("loading, loaded and failed", async () => {
    track(mount(() => <ChatMedia items={images(2)} />))
    const [a, b] = tiles()
    act(() => {
      a?.querySelector("img")?.dispatchEvent(new Event("load"))
      b?.querySelector("img")?.dispatchEvent(new Event("error"))
    })
    await tick()
    expect(a?.dataset.state).toBe("loaded")
    expect(b?.dataset.state).toBe("failed")
    expect(b?.querySelector("img")).toBeNull()
    expect(b?.textContent).toContain("Image 2 could not be loaded")
  })

  test("a pending image is a placeholder at its final aspect ratio", () => {
    track(mount(() => <ChatMedia items={[{ kind: "image", pending: true, alt: "Chart", width: 1200, height: 500 }]} />))
    const tile = one(".cr-media__tile--pending")
    expect(tile.tagName).toBe("DIV")
    expect(tile.getAttribute("aria-busy")).toBe("true")
    expect(tile.getAttribute("aria-label")).toBe("Chart, still arriving")
    expect(tile.style.aspectRatio).toBe("1200 / 500")
  })
})

describe("crow.media-viewer@1", () => {
  test("a click on an image opens it; the arrows step and stop at the ends; Escape closes", async () => {
    track(mount(() => <ChatMedia items={images(3)} />))
    expect(all("[data-part=media-viewer]")).toHaveLength(0)
    const second = tiles()[1] as HTMLElement
    act(() => second.focus())
    press(second)
    await tick()
    const viewer = one("[data-part=media-viewer]")
    expect(viewer.closest("[role=dialog]")).not.toBeNull()
    expect(viewer.textContent).toContain("2 of 3")
    expect(one<HTMLImageElement>(".cr-viewer__img").alt).toBe("Image 2")

    key(viewer, "ArrowRight")
    expect(viewer.textContent).toContain("3 of 3")
    expect(one(".cr-viewer__nav--next").getAttribute("aria-disabled")).toBe("true")
    key(viewer, "ArrowRight")
    expect(viewer.textContent).toContain("3 of 3")
    key(viewer, "ArrowLeft")
    key(viewer, "ArrowLeft")
    expect(viewer.textContent).toContain("1 of 3")
    expect(one<HTMLImageElement>(".cr-viewer__img").alt).toBe("Image 1")

    press(one("[aria-label='Next image']"))
    expect(viewer.textContent).toContain("2 of 3")

    key(document.activeElement ?? viewer, "Escape")
    await tick()
    expect(all("[data-part=media-viewer]")).toHaveLength(0)
    expect(document.activeElement).toBe(second)
  })

  test("the +N tile opens the viewer on that image, with every image in it", async () => {
    track(mount(() => <ChatMedia items={images(6)} />))
    press(tiles()[3])
    await tick()
    expect(one("[data-part=media-viewer]").textContent).toContain("4 of 6")
  })

  test("a sideways swipe steps between images", async () => {
    const index = cell(0)
    track(
      mount(() => (
        <MediaViewer open items={images(3)} index={useCell(index)} onIndexChange={(i) => index.set(i)} onClose={() => {}} />
      )),
    )
    await tick()
    const stage = one(".cr-viewer__stage")
    const fire = (type: string, x: number, y = 100) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      const list = [{ clientX: x, clientY: y }]
      Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : list })
      Object.defineProperty(event, "changedTouches", { value: list })
      act(() => {
        stage.dispatchEvent(event)
      })
    }
    fire("touchstart", 300)
    fire("touchend", 180)
    expect(index.peek()).toBe(1)
    fire("touchstart", 100)
    fire("touchend", 260)
    expect(index.peek()).toBe(0)
    fire("touchstart", 300, 100)
    fire("touchend", 280, 300)
    expect(index.peek()).toBe(0)
  })
})

describe("crow.chat-media@1 audio, video and files", () => {
  test("audio plays and pauses from its button and shows the time", async () => {
    let played = 0
    let paused = 0
    const play = HTMLMediaElement.prototype.play
    const pause = HTMLMediaElement.prototype.pause
    HTMLMediaElement.prototype.play = () => {
      played++
      return Promise.resolve()
    }
    HTMLMediaElement.prototype.pause = () => {
      paused++
    }
    try {
      track(mount(() => <ChatMedia items={[{ kind: "audio", src: "blob:voice", name: "Voice note", duration: 65 }]} />))
      const row = one("[data-kind=audio]")
      expect(one(".cr-media__time", row).textContent).toBe("0:00 / 1:05")
      expect(row.querySelectorAll(".cr-media__bar").length).toBe(40)
      const button = () => one("button", row)
      expect(button().getAttribute("aria-label")).toBe("Play Voice note")
      press(button())
      await tick()
      expect(played).toBe(1)
      expect(button().getAttribute("aria-label")).toBe("Pause Voice note")
      press(button())
      await tick()
      expect(paused).toBeGreaterThanOrEqual(1)
      expect(button().getAttribute("aria-label")).toBe("Play Voice note")
    } finally {
      HTMLMediaElement.prototype.play = play
      HTMLMediaElement.prototype.pause = pause
    }
  })

  test("a given waveform sets the bars", () => {
    track(mount(() => <ChatMedia items={[{ kind: "audio", src: "blob:a", waveform: [0.5, 1, 0.25] }]} />))
    expect(all(".cr-media__bar").map((b) => b.style.height)).toEqual(["50%", "100%", "25%"])
  })

  test("video has controls and a poster, sized like an image", () => {
    track(
      mount(() => <ChatMedia items={[{ kind: "video", src: "blob:clip", poster: "blob:poster", width: 1920, height: 1080 }]} />),
    )
    const video = one<HTMLVideoElement>("video[data-kind=video]")
    expect(video.hasAttribute("controls")).toBe(true)
    expect(video.getAttribute("poster")).toBe("blob:poster")
    expect(video.style.aspectRatio).toBe("1920 / 1080")
  })

  test("a file is a card with its name, type and size, and its action", () => {
    const opened: string[] = []
    track(
      mount(() => (
        <ChatMedia
          items={[{ kind: "file", name: "report.pdf", type: "application/pdf", size: 2_621_440 }]}
          onOpen={(item, index) => opened.push(`${item.name}@${index}`)}
        />
      )),
    )
    const card = one("[data-kind=file]")
    expect(card.textContent).toContain("report.pdf")
    expect(card.textContent).toContain("PDF · 2.5 MB")
    press(one("[aria-label='Open report.pdf']", card))
    expect(opened).toEqual(["report.pdf@0"])
  })

  test("without onOpen a file with a src gets a download link", () => {
    track(mount(() => <ChatMedia items={[{ kind: "file", name: "data.csv", src: "blob:csv", size: 900 }]} />))
    const link = one<HTMLAnchorElement>("[aria-label='Download data.csv']")
    expect(link.getAttribute("href")).toBe("blob:csv")
    expect(link.getAttribute("download")).toBe("data.csv")
    expect(one("[data-kind=file]").textContent).toContain("CSV · 900 B")
  })

  test("mixed items keep their order", () => {
    track(
      mount(() => (
        <ChatMedia items={[image(1), image(2), { kind: "audio", src: "blob:a" }, { kind: "file", name: "a.zip" }, image(3)]} />
      )),
    )
    const kids = [...one("[data-part=chat-media]").children]
      .map((el) => (el as HTMLElement).dataset.layout ?? (el as HTMLElement).dataset.kind)
      .filter(Boolean)
    expect(kids).toEqual(["pair", "audio", "file", "single"])
  })
})
