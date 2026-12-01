// crow.chat-media@1: media in a chat message (images laid out by count, audio with a waveform, video, file cards), and
// crow.media-viewer@1: the large view of images it opens, with arrow keys, buttons and a sideways swipe to step.

import { Icon, IconButton, sheetOr } from "@aiviarium/sparrow-client/ui"
import type { JSX } from "@solidjs/web"
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/solid/dialog"
import { createEffect, createMemo, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js"
import { part } from "../part"
import { ensureCrowStyles } from "../styles"
import {
  type ChatMediaItem,
  fileIcon,
  fileSizeText,
  fileTypeLabel,
  formatClock,
  GRID_MAX,
  gridLayout,
  type MediaRun,
  mediaRuns,
  ratioOf,
  type ShownImage,
  stepIndex,
  swipeStep,
  waveBars,
} from "./media"

export interface ChatMediaProps {
  items: ChatMediaItem[]
  /**
   * The action of a file card. Without it a file with a `src` gets a download link, and one without a `src` has no
   * action.
   */
  onOpen?: (item: ChatMediaItem, index: number) => void
}

export const ChatMedia = part<ChatMediaProps>("crow.chat-media@1", (props) => {
  ensureCrowStyles()
  // One read of `items` makes both the runs and the viewer's list, so they agree even when the prop is a new array on
  // every read.
  const model = createMemo(() => mediaRuns(props.items))
  const [viewing, setViewing] = createSignal<number | null>(null)
  return (
    <div class="cr-media" data-part="chat-media">
      <For keyed={false} each={model().runs}>
        {(run) => (
          <Switch>
            <Match when={run().kind === "images"}>
              <ImageGrid
                items={(run() as Extract<MediaRun, { kind: "images" }>).items}
                onOpen={(view) => view >= 0 && setViewing(view)}
              />
            </Match>
            <Match when={run().kind === "one" && (run() as Extract<MediaRun, { kind: "one" }>)}>
              {(one) => (
                <Switch>
                  <Match when={one().item.kind === "audio"}>
                    <MediaAudio item={one().item} />
                  </Match>
                  <Match when={one().item.kind === "video"}>
                    <MediaVideo item={one().item} />
                  </Match>
                  <Match when={one().item.kind === "file"}>
                    <MediaFile
                      item={one().item}
                      onOpen={props.onOpen ? () => props.onOpen?.(one().item, one().index) : undefined}
                    />
                  </Match>
                </Switch>
              )}
            </Match>
          </Switch>
        )}
      </For>
      <MediaViewer
        open={viewing() !== null}
        items={model().viewable}
        index={viewing() ?? 0}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
    </div>
  )
})

function ImageGrid(props: { items: ShownImage[]; onOpen: (view: number) => void }): JSX.Element {
  const count = () => props.items.length
  const shown = () => props.items.slice(0, GRID_MAX)
  const more = () => count() - GRID_MAX
  return (
    <div
      class="cr-media__images"
      data-layout={gridLayout(count())}
      data-count={count()}
      role="group"
      aria-label={count() === 1 ? "Image" : `${count()} images`}
    >
      <For keyed={false} each={shown()}>
        {(entry, i) => (
          <MediaImage
            item={entry().item}
            single={count() === 1}
            more={i === GRID_MAX - 1 && more() > 0 ? more() : 0}
            onOpen={() => props.onOpen(entry().view)}
          />
        )}
      </For>
    </div>
  )
}

function MediaImage(props: { item: ChatMediaItem; single: boolean; more: number; onOpen: () => void }): JSX.Element {
  const [state, setState] = createSignal<"loading" | "loaded" | "failed">("loading")
  // A new source (a pending image that lands, a streamed update) loads afresh.
  createEffect(
    () => props.item.src,
    () => {
      setState("loading")
    },
    { defer: true },
  )
  const style = () => (props.single ? { "aspect-ratio": ratioOf(props.item) } : undefined)
  const label = () => props.item.alt || props.item.name || "Image"
  return (
    <Show
      when={!props.item.pending && props.item.src}
      fallback={
        <div
          class="cr-media__tile cr-media__tile--pending"
          data-state="pending"
          role="img"
          aria-label={`${label()}, still arriving`}
          aria-busy="true"
          style={style()}
        />
      }
    >
      <button
        type="button"
        class="cr-media__tile"
        data-state={state()}
        aria-label={props.more > 0 ? `${label()}, and ${props.more} more` : `Open ${label()}`}
        style={style()}
        onClick={() => props.onOpen()}
      >
        <Show
          when={state() !== "failed"}
          fallback={
            <span class="cr-media__failed">
              <Icon name="eye-off" size="sm" />
              <span>{props.item.alt ? `${props.item.alt} could not be loaded` : "The image could not be loaded"}</span>
            </span>
          }
        >
          <img
            ref={(img) =>
              queueMicrotask(() => {
                if (img.complete && img.naturalWidth > 0) setState("loaded")
              })
            }
            class="cr-media__img"
            src={props.item.src}
            alt={props.item.alt ?? ""}
            width={props.item.width}
            height={props.item.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setState("loaded")}
            onError={() => setState("failed")}
          />
        </Show>
        <Show when={props.more > 0}>
          <span class="cr-media__more" aria-hidden="true">
            +{props.more}
          </span>
        </Show>
      </button>
    </Show>
  )
}

function MediaAudio(props: { item: ChatMediaItem }): JSX.Element {
  let audio: HTMLAudioElement | undefined
  const [playing, setPlaying] = createSignal(false)
  const [time, setTime] = createSignal(0)
  const [length, setLength] = createSignal<number | undefined>(undefined)
  const total = () => length() ?? props.item.duration ?? 0
  const bars = () => props.item.waveform ?? waveBars(props.item.src ?? props.item.name ?? "audio")
  const name = () => props.item.name || props.item.alt || "Audio"
  const toggle = () => {
    if (!audio) return
    if (playing()) {
      audio.pause()
      setPlaying(false)
      return
    }
    setPlaying(true)
    try {
      Promise.resolve(audio.play()).catch(() => setPlaying(false))
    } catch {
      setPlaying(false)
    }
  }
  onCleanup(() => audio?.pause?.())
  return (
    <div class="cr-media__audio" data-kind="audio" data-playing={playing() ? "" : undefined}>
      <span class="cr-media__play">
        <IconButton
          icon={playing() ? "pause" : "play"}
          label={playing() ? `Pause ${name()}` : `Play ${name()}`}
          disabled={props.item.pending || !props.item.src}
          onClick={toggle}
        />
      </span>
      <div class="cr-media__wave" aria-hidden="true">
        <For each={bars()}>
          {(v) => <span class="cr-media__bar" style={{ height: `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%` }} />}
        </For>
      </div>
      <span class="cr-media__time">
        {formatClock(time())} / {formatClock(total())}
      </span>
      {/* biome-ignore lint/a11y/useMediaCaption: the element is hidden and driven by the button; a transcript is the app's */}
      <audio
        ref={(el) => {
          audio = el
        }}
        src={props.item.src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d)) setLength(d)
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setTime(0)
        }}
      />
    </div>
  )
}

function MediaVideo(props: { item: ChatMediaItem }): JSX.Element {
  const ratio = () => ratioOf(props.item) ?? "16 / 9"
  return (
    <Show
      when={!props.item.pending && props.item.src}
      fallback={
        <div
          class="cr-media__video cr-media__tile--pending"
          data-kind="video"
          data-state="pending"
          role="img"
          aria-label={`${props.item.alt || props.item.name || "Video"}, still arriving`}
          aria-busy="true"
          style={{ "aspect-ratio": ratio() }}
        />
      }
    >
      {/* biome-ignore lint/a11y/useMediaCaption: captions come with the source, which the app provides */}
      <video
        class="cr-media__video"
        data-kind="video"
        src={props.item.src}
        poster={props.item.poster}
        controls
        preload="metadata"
        aria-label={props.item.alt || props.item.name}
        style={{ "aspect-ratio": ratio() }}
      />
    </Show>
  )
}

function MediaFile(props: { item: ChatMediaItem; onOpen?: () => void }): JSX.Element {
  const name = () => props.item.name || "File"
  const meta = () =>
    [fileTypeLabel(props.item), props.item.size !== undefined ? fileSizeText(props.item.size) : undefined]
      .filter(Boolean)
      .join(" · ")
  return (
    <div class="cr-media__file" data-kind="file" data-state={props.item.pending ? "pending" : undefined}>
      <span class="cr-media__file-icon" aria-hidden="true">
        <Icon name={fileIcon(props.item)} />
      </span>
      <span class="cr-media__file-text">
        <span class="cr-media__file-name">{name()}</span>
        <Show when={meta()}>
          <span class="cr-media__file-meta">{meta()}</span>
        </Show>
      </span>
      <Show when={!props.item.pending}>
        <Show
          when={props.onOpen}
          fallback={
            <Show when={props.item.src}>
              <a
                class="sp-icon-btn cr-media__file-action"
                href={props.item.src}
                download={props.item.name ?? ""}
                aria-label={`Download ${name()}`}
                title={`Download ${name()}`}
              >
                <Icon name="download" />
              </a>
            </Show>
          }
        >
          <span class="cr-media__file-action">
            <IconButton label={`Open ${name()}`} icon="arrow-up-right" onClick={() => props.onOpen?.()} />
          </span>
        </Show>
      </Show>
    </div>
  )
}

export interface MediaViewerProps {
  /** Whether the viewer is shown. */
  open: boolean
  /** Called on Escape, the close button, a press outside, or a swipe down of the sheet on a phone. */
  onClose: () => void
  /** The images, in order. */
  items: ChatMediaItem[]
  /** The image shown. */
  index: number
  /** Called with the next index when the arrow keys, the buttons or a sideways swipe move to another image. */
  onIndexChange?: (index: number) => void
}

export const MediaViewer = part<MediaViewerProps>("crow.media-viewer@1", (props) => {
  ensureCrowStyles()
  const count = () => props.items.length
  const at = () => Math.min(Math.max(0, props.index), Math.max(0, count() - 1))
  const current = () => props.items[at()]
  const name = () => current()?.alt || current()?.name || "Image"
  const go = (delta: number) => {
    const next = stepIndex(at(), delta, count())
    if (next !== at()) props.onIndexChange?.(next)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault()
      go(-1)
    } else if (e.key === "ArrowRight") {
      e.preventDefault()
      go(1)
    }
  }
  let start: { x: number; y: number } | null = null
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]
    start = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null
  }
  const onTouchMove = (e: TouchEvent) => {
    // A second finger is a pinch, not a swipe.
    if (e.touches.length > 1) start = null
  }
  const onTouchEnd = (e: TouchEvent) => {
    const t = e.changedTouches[0]
    if (!start || !t) return
    const step = swipeStep(t.clientX - start.x, t.clientY - start.y)
    start = null
    if (step) go(step)
  }
  return (
    <Dialog
      open={props.open}
      presentation={sheetOr("dialog")}
      onOpenChange={(next: boolean) => {
        if (!next) props.onClose()
      }}
    >
      <DialogBackdrop class="sp-ui sp-scrim sp-scrim--center" />
      <DialogContent
        class="sp-ui sp-dialog cr-viewer"
        data-part="media-viewer-dialog"
        initialFocus="content"
        onKeyDown={onKeyDown}
      >
        <div class="cr-viewer__inner" data-part="media-viewer">
          <div class="cr-viewer__bar">
            <DialogTitle class="sp-sr-only">{name()}</DialogTitle>
            <span class="cr-viewer__count" aria-live="polite">
              <Show when={count() > 1} fallback={current()?.name}>
                {at() + 1} of {count()}
              </Show>
            </span>
            <IconButton icon="x" label="Close" onClick={() => props.onClose()} />
          </div>
          <div class="cr-viewer__stage" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
            <Show when={count() > 1}>
              <button
                type="button"
                class="sp-icon-btn cr-viewer__nav cr-viewer__nav--prev"
                aria-label="Previous image"
                aria-disabled={at() === 0 ? "true" : "false"}
                onClick={() => go(-1)}
              >
                <Icon name="chevron-left" />
              </button>
            </Show>
            <Show when={current()?.src} keyed>
              {(src) => (
                <img
                  class="cr-viewer__img"
                  src={src}
                  alt={current()?.alt ?? ""}
                  width={current()?.width}
                  height={current()?.height}
                  draggable={false}
                />
              )}
            </Show>
            <Show when={count() > 1}>
              <button
                type="button"
                class="sp-icon-btn cr-viewer__nav cr-viewer__nav--next"
                aria-label="Next image"
                aria-disabled={at() === count() - 1 ? "true" : "false"}
                onClick={() => go(1)}
              >
                <Icon name="chevron-right" />
              </button>
            </Show>
          </div>
          <Show when={current()?.alt}>
            <p class="cr-viewer__caption">{current()?.alt}</p>
          </Show>
        </div>
      </DialogContent>
    </Dialog>
  )
})
