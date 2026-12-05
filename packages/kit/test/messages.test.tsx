// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MessageList, ReactionBar, atEndOf, dayLabel, keepPlace, messageRows, type MessageListItem } from '../src/index.js';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function mount(view: () => ReactNode): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sp-ui';
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => {
    r.render(view());
  });
  cleanups.push(() => {
    act(() => r.unmount());
    el.remove();
  });
  return el;
}

const NOW = new Date(2026, 11, 4, 12, 0);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
const item = (id: string, who: string, when: Date, extra: Partial<MessageListItem> = {}): MessageListItem => ({ id, author: { name: who }, at: when, body: `text of ${id}`, ...extra });

describe('dayLabel', () => {
  it('says Today and Yesterday, then the weekday within the week, then the date', () => {
    expect(dayLabel(at(4, 9), NOW, 'en-US')).toBe('Today');
    expect(dayLabel(at(3, 23), NOW, 'en-US')).toBe('Yesterday');
    expect(dayLabel(at(1, 9), NOW, 'en-US')).toBe('Tuesday');
    expect(dayLabel(new Date(2026, 10, 20), NOW, 'en-US')).toBe('Fri, Nov 20');
    expect(dayLabel(new Date(2025, 5, 3), NOW, 'en-US')).toContain('2025');
  });
});

describe('messageRows', () => {
  it('puts a separator at each day and the unread line before the first unread one', () => {
    const rows = messageRows([item('a', 'Ada', at(3, 9)), item('b', 'Ada', at(4, 9)), item('c', 'Mo', at(4, 10))], { unreadFrom: 'c', now: NOW, locale: 'en-US' });
    expect(rows.map((r) => r.type)).toEqual(['day', 'message', 'day', 'message', 'unread', 'message']);
    expect(rows[0]).toMatchObject({ label: 'Yesterday' });
  });

  it('groups a person’s messages within five minutes, never across a day, an unread line or a thread', () => {
    const rows = messageRows(
      [item('a', 'Ada', at(4, 9, 0)), item('b', 'Ada', at(4, 9, 2)), item('c', 'Ada', at(4, 9, 30)), item('d', 'Mo', at(4, 9, 31)), item('e', 'Mo', at(4, 9, 32), { replies: { count: 1 } }), item('f', 'Mo', at(4, 9, 33))],
      { unreadFrom: 'f', now: NOW },
    );
    const grouped = rows.filter((r) => r.type === 'message').map((r) => (r.type === 'message' ? r.grouped : undefined));
    expect(grouped).toEqual([false, true, false, false, false, false]);
  });

  it('tells two people of one name apart by id', () => {
    const a = item('a', 'Sam', at(4, 9), { author: { name: 'Sam', id: '1' } });
    const b = item('b', 'Sam', at(4, 9, 1), { author: { name: 'Sam', id: '2' } });
    expect(messageRows([a, b], { now: NOW }).filter((r) => r.type === 'message').map((r) => (r.type === 'message' ? r.grouped : 0))).toEqual([false, false]);
  });
});

describe('keepPlace', () => {
  const was = { first: 'b', last: 'z', atEnd: false, height: 1000, top: 40 };
  it('stays put when nothing came, and follows the end when the reader is there', () => {
    expect(keepPlace(was, { first: 'b', last: 'z', height: 1000 })).toBeUndefined();
    expect(keepPlace({ ...was, atEnd: true }, { first: 'b', last: 'zz', height: 1100 })).toBe('end');
    expect(keepPlace(was, { first: 'b', last: 'zz', height: 1100 })).toBeUndefined();
  });
  it('keeps what was in view when older messages come above, and starts at the end', () => {
    expect(keepPlace(was, { first: 'a', last: 'z', height: 1300 })).toEqual({ top: 340 });
    expect(keepPlace({ atEnd: true, height: 0, top: 0 }, { first: 'a', last: 'z', height: 500 })).toBe('end');
  });
  it('knows an end', () => {
    expect(atEndOf({ scrollTop: 976, clientHeight: 20, scrollHeight: 1000 })).toBe(true);
    expect(atEndOf({ scrollTop: 100, clientHeight: 20, scrollHeight: 1000 })).toBe(false);
  });
});

describe('MessageList', () => {
  // The days are counted from the page's clock; pinning only Date keeps timers and animation frames real.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const items = [item('a', 'Ada', at(4, 9)), item('b', 'Mo', at(4, 10), { edited: true, replies: { count: 2, last: at(4, 11) }, reactions: [{ emoji: '👍', count: 2, mine: true, by: ['Ada', 'Mo'] }] })];

  it('draws a log of messages with day separators, an edited mark and a thread button', () => {
    const open = vi.fn();
    const el = mount(() => <MessageList label="Launch notes" items={items} onOpenThread={open} locale="en-US" />);
    const log = el.querySelector('[role="log"]')!;
    expect(log.getAttribute('aria-label')).toBe('Launch notes');
    expect(log.querySelectorAll('[data-message]')).toHaveLength(2);
    expect(log.querySelector('[role="separator"]')?.getAttribute('aria-label')).toBe('Today');
    expect(el.querySelector('.sp-msg__edited')?.textContent).toBe('edited');
    const replies = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('2 replies'))!;
    act(() => replies.click());
    expect(open).toHaveBeenCalledWith('b');
  });

  it('toggles a reaction from its chip, and shows who in its tooltip', () => {
    const react = vi.fn();
    const el = mount(() => <MessageList label="Notes" items={items} onReact={react} />);
    const chip = el.querySelector('[data-reaction="👍"]') as HTMLButtonElement;
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.getAttribute('data-tip')).toBe('Ada, Mo');
    act(() => chip.click());
    expect(react).toHaveBeenCalledWith('b', '👍');
  });

  it('marks the unread line, the focused message and the ones that mention the reader', () => {
    const el = mount(() => <MessageList label="Notes" items={[item('a', 'Ada', at(4, 9)), item('b', 'Mo', at(4, 10), { mentioned: true })]} unreadFrom="b" focus="a" />);
    expect(el.querySelector('[data-unread-line]')).not.toBeNull();
    expect(el.querySelector('[data-message="a"]')?.hasAttribute('data-focus')).toBe(true);
    expect(el.querySelector('[data-message="b"]')?.hasAttribute('data-mention')).toBe(true);
  });

  it('offers older messages, and a jump to newer ones', () => {
    const older = vi.fn();
    const latest = vi.fn();
    const el = mount(() => <MessageList label="Notes" items={items} hasOlder onLoadOlder={older} hasNewer onJumpToLatest={latest} />);
    act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Load older')!.click());
    expect(older).toHaveBeenCalled();
    act(() => (el.querySelector('[aria-label="Jump to latest"]') as HTMLButtonElement).click());
    expect(latest).toHaveBeenCalled();
  });

  it('draws the states in place of the messages', () => {
    expect(mount(() => <MessageList label="Notes" items={[]} loading />).querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(mount(() => <MessageList label="Notes" items={[]} empty={<p>Say hello</p>} />).textContent).toContain('Say hello');
    const retry = vi.fn();
    const el = mount(() => <MessageList label="Notes" items={[]} error={{ title: 'Could not load', detail: 'offline', retry }} />);
    expect(el.textContent).toContain('Could not load');
    act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!.click());
    expect(retry).toHaveBeenCalled();
  });

  it('gives a message its actions as a menu button', () => {
    const run = vi.fn();
    const el = mount(() => <MessageList label="Notes" items={[item('a', 'Ada', at(4, 9), { menu: [{ label: 'Edit', run }] })]} />);
    expect(el.querySelector('[aria-label="Message actions"]')).not.toBeNull();
  });
});

describe('ReactionBar', () => {
  it('shows the reactions and adds one from the picker', () => {
    const toggle = vi.fn();
    const el = mount(() => <ReactionBar reactions={[{ emoji: '🎉', count: 1, mine: false }]} onToggle={toggle} />);
    expect(el.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Reactions');
    act(() => (el.querySelector('[data-reaction="🎉"]') as HTMLButtonElement).click());
    expect(toggle).toHaveBeenCalledWith('🎉');
    expect(el.querySelector('[aria-label="Add reaction"]')).not.toBeNull();
  });

  it('only shows when it can not toggle', () => {
    const el = mount(() => <ReactionBar reactions={[{ emoji: '🎉', count: 1, mine: false }]} />);
    expect((el.querySelector('[data-reaction="🎉"]') as HTMLButtonElement).disabled).toBe(true);
    expect(el.querySelector('[aria-label="Add reaction"]')).toBeNull();
  });
});
