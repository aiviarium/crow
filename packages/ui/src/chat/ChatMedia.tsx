// crow.chat-media@1: media in a chat message (images laid out by count, audio with a waveform, video, file cards), and
// crow.media-viewer@1: the large view of images it opens, with arrow keys, buttons and a sideways swipe to step.

import { Dialog } from "@base-ui/react/dialog"
import { Drawer } from "@base-ui/react/drawer"
import { Icon, IconButton, usePhone } from "@crow/kit"
import { type ReactNode, type TouchEvent as ReactTouchEvent, useEffect, useMemo, useRef, useState } from "react"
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
  const model = useMemo(() => mediaRuns(props.items), [props.items])
  const [viewing, setViewing] = useState<number | null>(null)
  return (
    <div className="cr-media" data-part="chat-media">
      {model.runs.map((run) => {
        // Keyed by kind and the run's first position in `items`, so a streamed message that appends keeps each part's
        // state (a playing clip, a loaded image) on the same item.
        if (run.kind === "images") {
          return (
            <ImageGrid key={`images-${run.items[0]?.index}`} items={run.items} onOpen={(view) => view >= 0 && setViewing(view)} />
          )
        }
        if (run.item.kind === "audio") return <MediaAudio key={`audio-${run.index}`} item={run.item} />
        if (run.item.kind === "video") return <MediaVideo key={`video-${run.index}`} item={run.item} />
        if (run.item.kind === "file") {
          return (
            <MediaFile
              key={`file-${run.index}`}
              item={run.item}
              onOpen={props.onOpen ? () => props.onOpen?.(run.item, run.index) : undefined}
            />
          )
        }
        return null
      })}
      <MediaViewer
        open={viewing !== null}
        items={model.viewable}
        index={viewing ?? 0}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
    </div>
  )
})

function ImageGrid(props: { items: ShownImage[]; onOpen: (view: number) => void }): ReactNode {
  const count = props.items.length
  const shown = props.items.slice(0, GRID_MAX)
  const more = count - GRID_MAX
  return (
    <div
      className="cr-media__images"
      data-layout={gridLayout(count)}
      data-count={count}
      role="group"
      aria-label={count === 1 ? "Image" : `${count} images`}
    >
      {shown.map((entry, i) => (
        <MediaImage
          key={entry.index}
          item={entry.item}
          single={count === 1}
          more={i === GRID_MAX - 1 && more > 0 ? more : 0}
          onOpen={() => props.onOpen(entry.view)}
        />
      ))}
    </div>
  )
}

function MediaImage(props: { item: ChatMediaItem; single: boolean; more: number; onOpen: () => void }): ReactNode {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading")
  const imgRef = useRef<HTMLImageElement | null>(null)
  const prevSrcRef = useRef(props.item.src)

  // A new source (a pending image that lands, a streamed update) loads afresh.
  useEffect(() => {
    if (prevSrcRef.current !== props.item.src) {
      prevSrcRef.current = props.item.src
      setState("loading")
    }
    const img = imgRef.current
    if (img?.complete && img.naturalWidth > 0) setState("loaded")
  }, [props.item.src])

  const ratio = ratioOf(props.item)
  const style = props.single && ratio ? { aspectRatio: ratio } : undefined
  const label = props.item.alt || props.item.name || "Image"

  if (props.item.pending || !props.item.src) {
    return (
      <div
        className="cr-media__tile cr-media__tile--pending"
        data-state="pending"
        role="img"
        aria-label={`${label}, still arriving`}
        aria-busy="true"
        style={style}
      />
    )
  }

  return (
    <button
      type="button"
      className="cr-media__tile"
      data-state={state}
      aria-label={props.more > 0 ? `${label}, and ${props.more} more` : `Open ${label}`}
      style={style}
      onClick={() => props.onOpen()}
    >
      {state === "failed" ? (
        <span className="cr-media__failed">
          <Icon name="eye-off" size="sm" />
          <span>{props.item.alt ? `${props.item.alt} could not be loaded` : "The image could not be loaded"}</span>
        </span>
      ) : (
        <img
          ref={imgRef}
          className="cr-media__img"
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
      )}
      {props.more > 0 ? (
        <span className="cr-media__more" aria-hidden="true">
          +{props.more}
        </span>
      ) : null}
    </button>
  )
}

function MediaAudio(props: { item: ChatMediaItem }): ReactNode {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState<number | undefined>(undefined)
  const total = length ?? props.item.duration ?? 0
  const bars = props.item.waveform ?? waveBars(props.item.src ?? props.item.name ?? "audio")
  const name = props.item.name || props.item.alt || "Audio"

  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) {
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

  useEffect(() => () => audioRef.current?.pause?.(), [])

  return (
    <div className="cr-media__audio" data-kind="audio" data-playing={playing ? "" : undefined}>
      <span className="cr-media__play">
        <IconButton
          icon={playing ? "pause" : "play"}
          label={playing ? `Pause ${name}` : `Play ${name}`}
          disabled={props.item.pending || !props.item.src}
          onClick={toggle}
        />
      </span>
      <div className="cr-media__wave" aria-hidden="true">
        {bars.map((v, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: waveform bars are positional, stateless and never reorder
          <span key={i} className="cr-media__bar" style={{ height: `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%` }} />
        ))}
      </div>
      <span className="cr-media__time">
        {formatClock(time)} / {formatClock(total)}
      </span>
      {/* biome-ignore lint/a11y/useMediaCaption: the element is hidden and driven by the button; a transcript is the app's */}
      <audio
        ref={audioRef}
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

function MediaVideo(props: { item: ChatMediaItem }): ReactNode {
  const ratio = ratioOf(props.item) ?? "16 / 9"
  if (props.item.pending || !props.item.src) {
    return (
      <div
        className="cr-media__video cr-media__tile--pending"
        data-kind="video"
        data-state="pending"
        role="img"
        aria-label={`${props.item.alt || props.item.name || "Video"}, still arriving`}
        aria-busy="true"
        style={{ aspectRatio: ratio }}
      />
    )
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: captions come with the source, which the app provides
    <video
      className="cr-media__video"
      data-kind="video"
      src={props.item.src}
      poster={props.item.poster}
      controls
      preload="metadata"
      aria-label={props.item.alt || props.item.name}
      style={{ aspectRatio: ratio }}
    />
  )
}

function MediaFile(props: { item: ChatMediaItem; onOpen?: () => void }): ReactNode {
  const name = props.item.name || "File"
  const meta = [fileTypeLabel(props.item), props.item.size !== undefined ? fileSizeText(props.item.size) : undefined]
    .filter(Boolean)
    .join(" · ")
  return (
    <div className="cr-media__file" data-kind="file" data-state={props.item.pending ? "pending" : undefined}>
      <span className="cr-media__file-icon" aria-hidden="true">
        <Icon name={fileIcon(props.item)} />
      </span>
      <span className="cr-media__file-text">
        <span className="cr-media__file-name">{name}</span>
        {meta ? <span className="cr-media__file-meta">{meta}</span> : null}
      </span>
      {!props.item.pending ? (
        props.onOpen ? (
          <span className="cr-media__file-action">
            <IconButton label={`Open ${name}`} icon="arrow-up-right" onClick={() => props.onOpen?.()} />
          </span>
        ) : props.item.src ? (
          <a
            className="sp-icon-btn cr-media__file-action"
            href={props.item.src}
            download={props.item.name ?? ""}
            aria-label={`Download ${name}`}
            title={`Download ${name}`}
          >
            <Icon name="download" />
          </a>
        ) : null
      ) : null}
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
  const isPhone = usePhone()
  const count = props.items.length
  const at = Math.min(Math.max(0, props.index), Math.max(0, count - 1))
  const current = props.items[at]
  const name = current?.alt || current?.name || "Image"
  const innerRef = useRef<HTMLDivElement | null>(null)
  const startRef = useRef<{ x: number; y: number } | null>(null)

  const go = (delta: number) => {
    const next = stepIndex(at, delta, count)
    if (next !== at) props.onIndexChange?.(next)
  }

  // The arrow keys step from the moment it opens, on the whole page: Base UI moves the focus in a frame later, and a
  // key pressed before that would be lost on the popup.
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    if (!props.open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        goRef.current(-1)
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        goRef.current(1)
      }
    }
    // Capture: the popup keeps its keys from bubbling to the document.
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [props.open])

  const onTouchStart = (e: ReactTouchEvent) => {
    const t = e.touches[0]
    startRef.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null
  }
  const onTouchMove = (e: ReactTouchEvent) => {
    // A second finger is a pinch, not a swipe.
    if (e.touches.length > 1) startRef.current = null
  }
  const onTouchEnd = (e: ReactTouchEvent) => {
    const t = e.changedTouches[0]
    const start = startRef.current
    if (!start || !t) return
    const step = swipeStep(t.clientX - start.x, t.clientY - start.y)
    startRef.current = null
    if (step) go(step)
  }

  const body = (TitleComponent: typeof Dialog.Title | typeof Drawer.Title) => (
    <div ref={innerRef} className="cr-viewer__inner" data-part="media-viewer" tabIndex={-1}>
      <div className="cr-viewer__bar">
        <TitleComponent className="sp-sr-only">{name}</TitleComponent>
        <span className="cr-viewer__count" aria-live="polite">
          {count > 1 ? `${at + 1} of ${count}` : current?.name}
        </span>
        <IconButton icon="x" label="Close" onClick={() => props.onClose()} />
      </div>
      <div className="cr-viewer__stage" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        {count > 1 ? (
          <button
            type="button"
            className="sp-icon-btn cr-viewer__nav cr-viewer__nav--prev"
            aria-label="Previous image"
            aria-disabled={at === 0 ? "true" : "false"}
            onClick={() => go(-1)}
          >
            <Icon name="chevron-left" />
          </button>
        ) : null}
        {current?.src ? (
          <img
            key={current.src}
            className="cr-viewer__img"
            src={current.src}
            alt={current.alt ?? ""}
            width={current.width}
            height={current.height}
            draggable={false}
          />
        ) : null}
        {count > 1 ? (
          <button
            type="button"
            className="sp-icon-btn cr-viewer__nav cr-viewer__nav--next"
            aria-label="Next image"
            aria-disabled={at === count - 1 ? "true" : "false"}
            onClick={() => go(1)}
          >
            <Icon name="chevron-right" />
          </button>
        ) : null}
      </div>
      {current?.alt ? <p className="cr-viewer__caption">{current.alt}</p> : null}
    </div>
  )

  if (isPhone) {
    return (
      <Drawer.Root
        open={props.open}
        swipeDirection="down"
        onOpenChange={(next) => {
          if (!next) props.onClose()
        }}
      >
        <Drawer.Portal>
          <Drawer.Backdrop className="sp-ui sp-scrim" />
          <Drawer.Viewport>
            <Drawer.Popup
              className="sp-ui sp-dialog cr-viewer"
              data-part="media-viewer-dialog"
              data-presentation="sheet"
              initialFocus={innerRef}
            >
              <Drawer.Content style={{ display: "contents" }}>{body(Drawer.Title)}</Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    )
  }

  return (
    <Dialog.Root
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="sp-ui sp-scrim sp-scrim--center" />
        <Dialog.Popup
          className="sp-ui sp-dialog cr-viewer"
          data-part="media-viewer-dialog"
          data-presentation="dialog"
          initialFocus={innerRef}
        >
          {body(Dialog.Title)}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
})
