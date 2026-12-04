/// <reference lib="dom" />
// Messages: a timeline of what people wrote, and the reactions under one. The module draws a message's text and files;
// the list lays them out by day and author, keeps its place while older ones load, and follows new ones while the
// reader is at the end.

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cx } from './common.js';
import { def } from './def.js';
import { Button, Callout, Empty, Icon, IconButton, Menu } from './kit.js';
import { itemMenu } from './menus.js';
import type { MenuItem } from './nav.js';
import { Popover } from './overlays.js';
import { Avatar, Skeleton } from './primitives.js';
import type { MessageListItem, MessageReaction } from './types.js';

// ---------- the timeline's rows ----------

/** Messages by the same person this close together share one head, in ms. */
export const MESSAGE_GROUP_MS = 5 * 60 * 1000;

/** What a day's separator says: Today, Yesterday, the weekday for the days before in the week, else the date. */
export function dayLabel(day: Date, now: Date = new Date(), locale?: string): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(day)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(day);
  const sameYear = day.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(day);
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export type MessageRow =
  | { type: 'day'; key: string; label: string }
  | { type: 'unread'; key: string }
  | { type: 'message'; key: string; item: MessageListItem; grouped: boolean };

/**
 * The timeline's rows: a separator at each new day, a line before the first unread message, and each message marked
 * as grouped when the one before is by the same person within MESSAGE_GROUP_MS on the same day.
 */
export function messageRows(items: readonly MessageListItem[], o: { unreadFrom?: string; now?: Date; locale?: string } = {}): MessageRow[] {
  const rows: MessageRow[] = [];
  let prev: MessageListItem | undefined;
  let broke = true;
  for (const item of items) {
    if (!prev || !sameDay(prev.at, item.at)) {
      rows.push({ type: 'day', key: `day:${item.at.getFullYear()}-${item.at.getMonth()}-${item.at.getDate()}`, label: dayLabel(item.at, o.now, o.locale) });
      broke = true;
    }
    if (o.unreadFrom === item.id) {
      rows.push({ type: 'unread', key: `unread:${item.id}` });
      broke = true;
    }
    const grouped = !broke && !!prev && prev.author.name === item.author.name && prev.author.id === item.author.id && item.at.getTime() - prev.at.getTime() < MESSAGE_GROUP_MS && !item.replies;
    rows.push({ type: 'message', key: item.id, item, grouped });
    broke = false;
    prev = item;
  }
  return rows;
}

/** Whether a scroller shows its end, within `slack` px. */
export const atEndOf = (el: { scrollTop: number; clientHeight: number; scrollHeight: number }, slack = 24) => el.scrollHeight - el.scrollTop - el.clientHeight <= slack;

// ---------- reactions ----------

/** The reactions a bar offers to add. */
export const QUICK_REACTIONS = ['👍', '❤️', '😄', '🎉', '🚀', '👀', '✅', '🙏'] as const;

const timeOf = (d: Date, locale?: string) => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(d);
const whenOf = (d: Date, locale?: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);

function ReactionChip(p: { r: MessageReaction; onToggle?: (emoji: string) => void }) {
  const names = p.r.by?.length ? p.r.by.join(', ') : undefined;
  return (
    <button
      type="button"
      className="sp-reaction"
      data-reaction={p.r.emoji}
      aria-pressed={p.r.mine}
      aria-label={`${p.r.emoji} ${p.r.count}${p.r.mine ? ', you reacted' : ''}`}
      data-tip={names}
      disabled={!p.onToggle}
      onClick={() => p.onToggle?.(p.r.emoji)}
    >
      <span className="sp-reaction__emoji">{p.r.emoji}</span>
      <span className="sp-reaction__count">{p.r.count}</span>
    </button>
  );
}

/** The emoji a person may add: a few common ones, as buttons. */
export function ReactionPicker(p: { onPick: (emoji: string) => void; chosen?: readonly string[] }) {
  return (
    <div className="sp-reaction-picker" role="group" aria-label="Reactions">
      {QUICK_REACTIONS.map((e) => (
        <button key={e} type="button" className="sp-reaction-picker__item" aria-label={e} aria-pressed={p.chosen?.includes(e) ?? false} onClick={() => p.onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  );
}

export const ReactionBar = def('sparrow.reaction-bar@1', (p) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="sp-reactions" data-part="reaction-bar" role="group" aria-label={p.label ?? 'Reactions'}>
      {p.reactions.map((r) => (
        <ReactionChip key={r.emoji} r={r} onToggle={p.onToggle} />
      ))}
      {p.onToggle ? (
        <Popover
          open={open}
          onOpenChange={setOpen}
          side="top"
          trigger={(t) => <IconButton {...t} icon="smile-plus" label="Add reaction" size="sm" />}
        >
          <ReactionPicker
            chosen={p.reactions.filter((r) => r.mine).map((r) => r.emoji)}
            onPick={(e) => {
              setOpen(false);
              p.onToggle?.(e);
            }}
          />
        </Popover>
      ) : null}
    </div>
  );
});

// ---------- the list ----------

/** Where a scroll is to be put after the rows changed. Pure, for the tests. */
export function keepPlace(was: { first?: string; last?: string; atEnd: boolean; height: number; top: number }, now: { first?: string; last?: string; height: number }): { top: number } | 'end' | undefined {
  if (was.first === undefined) return 'end';
  if (was.atEnd && now.last !== was.last) return 'end';
  // Older ones came in above: what was in view stays in view.
  if (now.first !== was.first && now.last === was.last && now.height > was.height) return { top: was.top + (now.height - was.height) };
  return undefined;
}

function Message(p: {
  item: MessageListItem;
  grouped: boolean;
  focused: boolean;
  onReact?: (id: string, emoji: string) => void;
  onOpenThread?: (id: string) => void;
  locale?: string;
}) {
  const i = p.item;
  const menu: MenuItem[] = i.menu ?? [];
  const toggle = p.onReact && i.reactions !== undefined ? (emoji: string) => p.onReact?.(i.id, emoji) : undefined;
  return (
    <li
      className="sp-msg"
      data-message={i.id}
      data-grouped={p.grouped || undefined}
      data-focus={p.focused || undefined}
      data-mention={i.mentioned || undefined}
      data-pending={i.pending || undefined}
      data-deleted={i.deleted || undefined}
      aria-label={`${i.author.name}, ${whenOf(i.at, p.locale)}`}
      tabIndex={-1}
      ref={menu.length ? itemMenu(() => menu, { label: 'Message' }) : undefined}
    >
      <div className="sp-msg__mark">
        {p.grouped ? (
          <time className="sp-msg__stamp" dateTime={i.at.toISOString()}>
            {timeOf(i.at, p.locale)}
          </time>
        ) : (
          <Avatar name={i.author.name} src={i.author.src} size="md" decorative />
        )}
      </div>
      <div className="sp-msg__main">
        {p.grouped ? null : (
          <div className="sp-msg__head">
            <span className="sp-msg__author">{i.author.name}</span>
            <time className="sp-msg__time" dateTime={i.at.toISOString()}>
              {timeOf(i.at, p.locale)}
            </time>
            {i.edited ? <span className="sp-msg__edited">edited</span> : null}
          </div>
        )}
        <div className="sp-msg__body">{i.body}</div>
        {i.media}
        {i.reactions?.length ? <ReactionBar reactions={i.reactions} onToggle={toggle} label={`Reactions to ${i.author.name}'s message`} /> : null}
        {i.replies && i.replies.count > 0 ? (
          <button type="button" className="sp-msg__replies" onClick={() => p.onOpenThread?.(i.id)} disabled={!p.onOpenThread}>
            <Icon name="messages-square" size="sm" />
            <span>{i.replies.count === 1 ? '1 reply' : `${i.replies.count} replies`}</span>
            {i.replies.last ? <span className="sp-msg__replies-last">{whenOf(i.replies.last, p.locale)}</span> : null}
          </button>
        ) : null}
      </div>
      {menu.length ? (
        <div className="sp-msg__more">
          <Menu items={menu} label="Message actions" />
        </div>
      ) : null}
    </li>
  );
}

export const MessageList = def('sparrow.message-list@1', (p) => {
  const scroller = useRef<HTMLDivElement | null>(null);
  const rows = useMemo(() => messageRows(p.items, { unreadFrom: p.unreadFrom, locale: p.locale }), [p.items, p.unreadFrom, p.locale]);
  const seen = useRef<{ first?: string; last?: string; atEnd: boolean; height: number; top: number }>({ atEnd: true, height: 0, top: 0 });
  const [atEnd, setAtEnd] = useState(true);
  const first = p.items[0]?.id;
  const last = p.items[p.items.length - 1]?.id;
  const live = useRef(p);
  live.current = p;

  const track = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const end = atEndOf(el);
    seen.current = { ...seen.current, atEnd: end, top: el.scrollTop, height: el.scrollHeight };
    setAtEnd((was) => (was === end ? was : end));
    live.current.onAtEnd?.(end);
    if (el.scrollTop < 80 && live.current.hasOlder && !live.current.loadingOlder) live.current.onLoadOlder?.();
  }, []);

  // Keep the reader's place as rows come and go: stay at the end when there, stay put when older ones come above.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const to = keepPlace(seen.current, { first, last, height: el.scrollHeight });
    if (to === 'end') el.scrollTop = el.scrollHeight;
    else if (to) el.scrollTop = to.top;
    seen.current = { first, last, atEnd: atEndOf(el), height: el.scrollHeight, top: el.scrollTop };
  }, [first, last, rows.length]);

  // A message to show: centred and marked; else the unread line when there is one, else the end.
  const focusId = p.focus;
  const unreadFrom = p.unreadFrom;
  const placed = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !last) return;
    const key = focusId ?? (unreadFrom ? `unread:${unreadFrom}` : undefined);
    if (!key || placed.current === key) return;
    const target = focusId ? el.querySelector(`[data-message="${CSS.escape(focusId)}"]`) : el.querySelector('[data-unread-line]');
    if (!target) return;
    placed.current = key;
    (target as HTMLElement).scrollIntoView({ block: focusId ? 'center' : 'start' });
    seen.current = { ...seen.current, atEnd: atEndOf(el), top: el.scrollTop, height: el.scrollHeight };
    setAtEnd(atEndOf(el));
  }, [focusId, unreadFrom, last, rows.length]);

  // The scroll's end changes as images load and the composer grows; follow it while the reader is at the end.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (seen.current.atEnd) el.scrollTop = el.scrollHeight;
    });
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  const jump = () => {
    const el = scroller.current;
    if (p.hasNewer) p.onJumpToLatest?.();
    else if (el) el.scrollTo({ top: el.scrollHeight });
  };

  if (p.error && !p.items.length)
    return (
      <div className="sp-messages sp-messages--state" data-part="message-list">
        <Callout tone="danger" title={p.error.title} actions={p.error.retry ? <Button size="sm" onClick={p.error.retry}>Retry</Button> : undefined}>
          {p.error.detail}
        </Callout>
      </div>
    );
  if (p.loading && !p.items.length)
    return (
      <div className="sp-messages sp-messages--state" data-part="message-list" aria-busy="true" aria-label={p.label}>
        <Skeleton lines={3} />
        <Skeleton lines={2} />
      </div>
    );
  if (!p.items.length)
    return (
      <div className="sp-messages sp-messages--state" data-part="message-list" aria-label={p.label}>
        {p.empty ?? <Empty icon="message-square" title="No messages yet" />}
      </div>
    );

  return (
    <div className="sp-messages-box" data-part="message-list">
      <div ref={scroller} className="sp-messages" role="log" aria-label={p.label} aria-live="polite" aria-relevant="additions" onScroll={track}>
        <ul className="sp-messages__list">
          {p.hasOlder ? (
            <li className="sp-messages__older">
              <Button size="sm" busy={p.loadingOlder} onClick={p.onLoadOlder}>
                Load older
              </Button>
            </li>
          ) : null}
          {rows.map((r) =>
            r.type === 'day' ? (
              <li key={r.key} className="sp-messages__day" role="separator" aria-label={r.label}>
                <span>{r.label}</span>
              </li>
            ) : r.type === 'unread' ? (
              <li key={r.key} className="sp-messages__unread" role="separator" aria-label="New messages" data-unread-line="">
                <span>New</span>
              </li>
            ) : (
              <Fragment key={r.key}>
                <Message item={r.item} grouped={r.grouped} focused={p.focus === r.item.id} onReact={p.onReact} onOpenThread={p.onOpenThread} locale={p.locale} />
              </Fragment>
            ),
          )}
        </ul>
      </div>
      {!atEnd || p.hasNewer ? (
        <div className={cx('sp-messages__jump')}>
          <IconButton icon="arrow-down" label="Jump to latest" variant="default" onClick={jump} />
        </div>
      ) : null}
    </div>
  );
});
