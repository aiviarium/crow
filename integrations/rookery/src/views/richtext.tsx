// A rich-text field: the kit's text area until the lazy editor module loads, and if it can't.

import { longPress, type MenuItem, PointMenu, TextArea } from "@crow/kit"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import type {
  Collab,
  CollabBinding,
  EditorModule,
  Features,
  Field,
  FieldMenuItem,
  ImageSource,
  MentionSource,
} from "../editor/api"
import type { Ctx } from "./common"

export interface RichTextProps {
  ctx: Ctx
  /** The text, or Markdown with the markdown feature. A new value replaces what is shown, except with `collab`. */
  value: string
  onChange?: (value: string) => void
  placeholder?: string
  /** The accessible name. */
  label: string
  readOnly?: boolean
  features?: Features
  /** Who "@" offers, with the mentions feature. */
  mentions?: MentionSource
  /** Where the "/" menu's Image gets an image. */
  images?: ImageSource
  /** A shared document to edit instead of `value`, through the collab module; the field stays plain if it can't load. */
  collab?: Collab
  /** The pages [[ offers, with the links feature. */
  links?: MentionSource
  /** Follows a link to a page when it is clicked. */
  openLink?: (uri: string) => void
  /** Called after every change to the document, the others' too, for what reads its structure (an outline). */
  onDocChange?: () => void
  /** Given the field once the editor has made it, and undefined when it goes. */
  onField?: (f: Field | undefined) => void
}

type MenuPoint = { x: number; y: number; items: MenuItem[]; back?: HTMLElement | null }

// The field's menu at a point, in the kit's menu; an entry with a group opens that group in its place.
const kitItems = (
  items: FieldMenuItem[],
  at: { x: number; y: number },
  back: HTMLElement,
  open: (m: MenuPoint) => void,
): MenuItem[] =>
  items.map((m) => ({
    label: m.items ? `${m.label}…` : m.label,
    ...(m.icon ? { icon: m.icon } : {}),
    ...(m.danger ? { danger: true } : {}),
    ...(m.disabled || (m.items && !m.items.length) ? { disabled: true } : {}),
    run: m.items ? () => open({ ...at, items: kitItems(m.items!, at, back, open), back }) : () => m.run?.(),
  }))

/**
 * Draws `children` once its place is near the viewport, and keeps drawing them; until then `fallback` holds the place.
 * A long thread of read-only comments would otherwise make an editor view for each, all at once.
 */
export function WhenNear(p: { children?: ReactNode; fallback: ReactNode; margin?: number }): ReactNode {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined")
  const at = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = at.current
    if (near || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: `${p.margin ?? 400}px` },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near, p.margin])
  return near ? p.children : <div ref={at}>{p.fallback}</div>
}

export function RichText(p: RichTextProps): ReactNode {
  // Made again when the features change: the schema and the plugins are the field's from its start.
  return <RichTextField key={JSON.stringify(p.features ?? {})} {...p} />
}

function RichTextField(p: RichTextProps): ReactNode {
  const [field, setField] = useState<Field | undefined>()
  const [failed, setFailed] = useState(false)
  const [menuAt, setMenuAt] = useState<MenuPoint | undefined>()
  // The value this field last showed or reported, so a value that is only our own change echoed back is left alone.
  const shownRef = useRef(p.value)
  const mountRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<Field | undefined>(undefined)
  const menuAtRef = useRef<MenuPoint | undefined>(menuAt)
  menuAtRef.current = menuAt
  const onChangeRef = useRef(p.onChange)
  onChangeRef.current = p.onChange
  const onDocChangeRef = useRef(p.onDocChange)
  onDocChangeRef.current = p.onDocChange
  const openLinkRef = useRef(p.openLink)
  openLinkRef.current = p.openLink
  const onFieldRef = useRef(p.onField)
  onFieldRef.current = p.onField

  const menuLabel = `${p.label} actions`

  // The kit's menu opened at a point leaves focus in the text, where keys would go on typing and Escape and the arrows
  // wouldn't reach the menu. It takes focus once it is drawn.
  useEffect(() => {
    if (!menuAt) return
    const doc = mountRef.current?.ownerDocument ?? document
    let tries = 0
    let raf = 0
    let attachedEl: HTMLElement | undefined
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      setMenuAt(undefined)
    }
    const focus = () => {
      const el = [...doc.querySelectorAll<HTMLElement>("[role=menu]")].find((m) => m.getAttribute("aria-label") === menuLabel)
      if (el) {
        el.focus()
        // Escape closes the menu and nothing else: the shell around would also take it as "go back".
        attachedEl = el
        el.addEventListener("keydown", onEsc)
      } else if (tries++ < 10) {
        raf = requestAnimationFrame(focus)
      }
    }
    raf = requestAnimationFrame(focus)
    return () => {
      cancelAnimationFrame(raf)
      attachedEl?.removeEventListener("keydown", onEsc)
    }
  }, [menuAt, menuLabel])

  // What the field is made with: the latest props when it is made. The effects below keep the value and readOnly up
  // to date after; the features remake it (RichText's key), and so does another shared document (the effect's deps).
  const make = useEffectEvent((m: EditorModule, at: HTMLElement, collab?: CollabBinding) =>
    m.createField(at, {
      value: shownRef.current,
      label: p.label,
      placeholder: p.placeholder,
      readOnly: p.readOnly,
      features: p.features,
      mentions: p.mentions,
      links: p.links,
      ...(p.openLink ? { openLink: (uri: string) => openLinkRef.current?.(uri) } : {}),
      images: p.images,
      collab,
      onDocChange: () => onDocChangeRef.current?.(),
      // A shared document's value is read only by a caller that asks: serializing it on each key costs.
      ...(collab && !p.onChange
        ? {}
        : {
            onChange: (v: string) => {
              shownRef.current = v
              onChangeRef.current?.(v)
            },
          }),
    }),
  )
  // The modules and the shared document as the field is made; the field is remade for another document only.
  const sources = useEffectEvent(() => ({ loadEditor: p.ctx.editor, loadCollab: p.ctx.collab, shared: p.collab }))
  const fragment = p.collab?.fragment

  useEffect(() => {
    const { loadEditor, loadCollab, shared } = sources()
    const atEl = mountRef.current
    if (!loadEditor || !atEl) {
      setFailed(true)
      return
    }
    let gone = false
    let cleanupField = () => {}
    const openMenu = (f: Field, at: { x: number; y: number }) => {
      const items = f.menu(at)
      setMenuAt({ ...at, items: kitItems(items, at, f.view.dom, setMenuAt), back: f.view.dom })
    }
    const collab = fragment ? (loadCollab?.() ?? Promise.reject(new Error("no collab module"))) : Promise.resolve(undefined)
    Promise.all([loadEditor(), collab])
      .then(([m, c]) => {
        if (gone || !mountRef.current) return
        const f = make(m, mountRef.current, c && shared && fragment ? c.bind({ ...shared, fragment }) : undefined)
        fieldRef.current = f
        setField(() => f)
        onFieldRef.current?.(f)
        // A right-click or a long press opens the field's menu in place of the browser's.
        const onMenu = (e: MouseEvent) => {
          e.preventDefault()
          if (!menuAtRef.current) openMenu(f, { x: e.clientX, y: e.clientY })
        }
        f.view.dom.addEventListener("contextmenu", onMenu)
        // Until the menu has taken focus, Escape in the text closes it too.
        const onEscape = (e: KeyboardEvent) => {
          if (e.key !== "Escape" || !menuAtRef.current) return
          e.preventDefault()
          e.stopPropagation()
          setMenuAt(undefined)
        }
        f.view.dom.addEventListener("keydown", onEscape)
        const unPress = longPress(f.view.dom, (at) => openMenu(f, at))
        cleanupField = () => {
          f.view.dom.removeEventListener("contextmenu", onMenu)
          f.view.dom.removeEventListener("keydown", onEscape)
          unPress()
        }
      })
      .catch(() => {
        if (!gone) setFailed(true)
      })
    return () => {
      gone = true
      cleanupField()
      if (fieldRef.current) onFieldRef.current?.(undefined)
      fieldRef.current?.destroy()
      fieldRef.current = undefined
      setField(undefined)
    }
  }, [fragment])

  useEffect(() => {
    // A shared document's content is the document's: a value from the view doesn't replace it.
    if (!field || p.value === shownRef.current || p.collab) return
    shownRef.current = p.value
    field.setValue(p.value)
  }, [field, p.value, p.collab])

  const readOnly = !!p.readOnly
  useEffect(() => {
    field?.setReadOnly(readOnly)
  }, [field, readOnly])

  return (
    <div className="rk-richtext" data-richtext={field ? "ready" : failed ? "plain" : "loading"}>
      <div ref={mountRef} />
      {/* A menu of its own for each opening, so a group opened from it doesn't wait on its closing. */}
      {menuAt ? (
        <PointMenu at={menuAt} onClose={() => setMenuAt((cur) => (cur === menuAt ? undefined : cur))} label={menuLabel} />
      ) : null}
      {!field ? (
        <TextArea
          label={p.label}
          placeholder={p.placeholder}
          readOnly={p.readOnly || !failed}
          value={p.value}
          onChange={(v) => {
            shownRef.current = v
            p.onChange?.(v)
          }}
        />
      ) : null}
    </div>
  )
}
