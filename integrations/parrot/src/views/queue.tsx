// The prompts waiting for the turn to end, over the composer: in the order they run, each editable, movable, sendable
// ahead of the others and removable. A paused queue says so and offers Resume.

import type { Item } from "@aiviarium/parrot-api"
import { Badge, Button, Icon, IconButton, moveKey, TextArea, usePhone } from "@crow/kit"
import { type KeyboardEvent, type ReactNode, useState } from "react"

/** What the panel does with its prompts; each answers whether it worked. */
export interface QueueActions {
  edit(item: string, text: string): Promise<boolean>
  /** Puts the prompt before another one, or last without one. */
  move(item: string, before?: string): Promise<boolean>
  /** Sends the prompt now, ahead of the others. */
  promote(item: string): Promise<boolean>
  remove(item: string): Promise<boolean>
  resume(): Promise<boolean>
}

/** The id of the prompt after `item` once `order` has it, for Sessions.move's `before`; none when it comes last. */
export function beforeIn(order: readonly string[], item: string): string | undefined {
  const i = order.indexOf(item)
  return i < 0 ? undefined : order[i + 1]
}

/** The order after a prompt moves next to another: its new place as `before`, or undefined when it did not move. */
export function dropped(
  order: readonly string[],
  item: string,
  target: string,
  after: boolean,
): { before: string | undefined } | undefined {
  const next = moveKey(order, item, target, after)
  if (next.every((k, i) => k === order[i])) return undefined
  return { before: beforeIn(next, item) }
}

const textOf = (i: Item) => (i.body.variant === "user" ? i.body.value.text : "")
const filesOf = (i: Item) => (i.body.variant === "user" ? i.body.value.attachments.length : 0)

function Row(p: {
  item: Item
  index: number
  count: number
  canSendNow: boolean
  phone: boolean
  actions: QueueActions
  order: readonly string[]
  dragging: string | undefined
  setDragging: (id: string | undefined) => void
  over: { id: string; after: boolean } | undefined
  setOver: (o: { id: string; after: boolean } | undefined) => void
}): ReactNode {
  const { item, actions, order } = p
  const [editing, setEditing] = useState<string>()
  const [busy, setBusy] = useState(false)
  const files = filesOf(item)
  const run = async (f: () => Promise<boolean>) => {
    setBusy(true)
    try {
      return await f()
    } finally {
      setBusy(false)
    }
  }
  const save = async (text: string) => {
    if (!text.trim()) return
    if (text === textOf(item) || (await run(() => actions.edit(item.id, text)))) setEditing(undefined)
  }
  const move = (to: number) => {
    const target = order[to]
    if (target) {
      const d = dropped(order, item.id, target, to > p.index)
      if (d) void run(() => actions.move(item.id, d.before))
    }
  }
  const onGripKey = (ev: KeyboardEvent) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return
    ev.preventDefault()
    move(p.index + (ev.key === "ArrowUp" ? -1 : 1))
  }
  const drop = p.over?.id === item.id ? (p.over.after ? "after" : "before") : undefined
  return (
    <li
      className="pa-queue__row"
      data-item={item.id}
      data-dragging={p.dragging === item.id ? "" : undefined}
      data-drop={drop}
      onDragOver={(ev) => {
        if (!p.dragging || p.dragging === item.id) return
        ev.preventDefault()
        const box = ev.currentTarget.getBoundingClientRect()
        p.setOver({ id: item.id, after: ev.clientY > box.top + box.height / 2 })
      }}
      onDrop={(ev) => {
        ev.preventDefault()
        const from = p.dragging
        const to = p.over
        p.setDragging(undefined)
        p.setOver(undefined)
        if (!from || !to) return
        const d = dropped(order, from, to.id, to.after)
        if (d) void run(() => actions.move(from, d.before))
      }}
    >
      {p.count > 1 ? (
        p.phone ? (
          <span className="pa-queue__moves">
            <IconButton
              icon="chevron-up"
              size="sm"
              variant="ghost"
              label="Move up"
              disabled={p.index === 0 || busy}
              onClick={() => move(p.index - 1)}
            />
            <IconButton
              icon="chevron-down"
              size="sm"
              variant="ghost"
              label="Move down"
              disabled={p.index === p.count - 1 || busy}
              onClick={() => move(p.index + 1)}
            />
          </span>
        ) : (
          <button
            type="button"
            className="pa-queue__grip"
            draggable
            aria-label="Move in the queue (arrow keys)"
            data-tip="Drag to reorder"
            onKeyDown={onGripKey}
            onDragStart={(ev) => {
              p.setDragging(item.id)
              ev.dataTransfer.effectAllowed = "move"
              ev.dataTransfer.setData("text/plain", item.id)
            }}
            onDragEnd={() => {
              p.setDragging(undefined)
              p.setOver(undefined)
            }}
          >
            <Icon name="grip" size="sm" />
          </button>
        )
      ) : null}
      {editing !== undefined ? (
        <div
          className="pa-queue__edit"
          role="group"
          aria-label="Edit the queued message"
          onKeyDown={(ev) => {
            if (ev.key === "Escape") {
              ev.stopPropagation()
              setEditing(undefined)
            }
          }}
        >
          <TextArea
            label="Edit the queued message"
            value={editing}
            onChange={setEditing}
            onSubmit={(v) => void save(v)}
            rows={2}
            autoResize
          />
          <div className="pa-queue__edit-actions">
            <Button size="sm" variant="ghost" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" busy={busy} disabled={!editing.trim()} onClick={() => void save(editing)}>
              Save
            </Button>
          </div>
        </div>
      ) : (
        <>
          <span className="pa-queue__text">{textOf(item)}</span>
          {files ? (
            <Badge>
              <Icon name="paperclip" size="sm" />
              {files}
            </Badge>
          ) : null}
          <span className="pa-queue__actions">
            <IconButton
              icon="pencil"
              size="sm"
              variant="ghost"
              label={files ? "Files can't be edited: take it out and send it again" : "Edit"}
              disabled={busy || files > 0}
              onClick={() => setEditing(textOf(item))}
            />
            {p.canSendNow ? (
              <IconButton
                icon="send"
                size="sm"
                variant="ghost"
                label="Send now"
                disabled={busy}
                onClick={() => void run(() => actions.promote(item.id))}
              />
            ) : null}
            <IconButton
              icon="x"
              size="sm"
              variant="ghost"
              label="Take out of the queue"
              disabled={busy}
              onClick={() => void run(() => actions.remove(item.id))}
            />
          </span>
        </>
      )}
    </li>
  )
}

/**
 * The queue. `items` are in the order they run. Send now is offered only where the agent can steer a turn that runs.
 * Nothing is drawn while the queue is empty.
 */
export function Queue(p: { items: readonly Item[]; paused: boolean; canSendNow: boolean; actions: QueueActions }): ReactNode {
  const phone = usePhone()
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<{ id: string; after: boolean }>()
  const [resuming, setResuming] = useState(false)
  if (p.items.length === 0) return null
  const order = p.items.map((i) => i.id)
  return (
    <section className="pa-queue" aria-label="Queued messages" data-paused={p.paused ? "" : undefined}>
      <header className="pa-queue__head">
        <span className="pa-queue__title">Queued · {p.items.length}</span>
        {p.paused ? <Badge tone="warn">Paused</Badge> : null}
        <span className="pa-queue__fill" />
        {p.paused ? (
          <Button
            size="sm"
            variant="primary"
            icon="play"
            busy={resuming}
            title="Start the first queued message"
            onClick={async () => {
              setResuming(true)
              try {
                await p.actions.resume()
              } finally {
                setResuming(false)
              }
            }}
          >
            Resume
          </Button>
        ) : null}
      </header>
      <ul className="pa-queue__list">
        {p.items.map((item, i) => (
          <Row
            key={item.id}
            item={item}
            index={i}
            count={p.items.length}
            canSendNow={p.canSendNow}
            phone={phone}
            actions={p.actions}
            order={order}
            dragging={dragging}
            setDragging={setDragging}
            over={over}
            setOver={setOver}
          />
        ))}
      </ul>
    </section>
  )
}
