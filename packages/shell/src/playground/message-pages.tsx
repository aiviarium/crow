// The playground's pages for the message list and the reaction bar: a day of messages with its threads and reactions,
// older ones loading above, and the bar on its own. The people and words are made up.

import { MessageList, ReactionBar, type MenuItem, type MessageListItem, type MessageReaction } from '@crow/kit';
import { useState } from 'react';
import type { Page } from './pages.js';

const MENU: MenuItem[] = [
  { label: 'Reply in thread', icon: 'messages-square', run: () => {} },
  { label: 'Edit', icon: 'pencil', run: () => {} },
  { label: 'Delete', icon: 'trash', danger: true, run: () => {} },
];

const day = (back: number, h: number, m: number) => {
  const d = new Date();
  d.setDate(d.getDate() - back);
  d.setHours(h, m, 0, 0);
  return d;
};

const SAMPLE: MessageListItem[] = [
  { id: 'm1', author: { name: 'Grace Okafor' }, at: day(1, 16, 40), body: 'Rollout notes are in the launch page.' },
  { id: 'm2', author: { name: 'Ada Lindqvist' }, at: day(1, 16, 44), body: 'Thanks. Checking web-2 now.', reactions: [{ emoji: '👍', count: 2, mine: true, by: ['Grace Okafor', 'Ada Lindqvist'] }] },
  { id: 'm3', author: { name: 'Ada Lindqvist' }, at: day(1, 16, 45), body: 'It restarted cleanly.' },
  { id: 'm4', author: { name: 'Mo Haddad' }, at: day(0, 9, 5), body: 'Good morning. Who has the backup naming change?', replies: { count: 3, last: day(0, 9, 30) }, mentioned: true },
  { id: 'm5', author: { name: 'Grace Okafor' }, at: day(0, 9, 31), body: 'Me, it is in review.', edited: true, reactions: [{ emoji: '🚀', count: 1, mine: false, by: ['Mo Haddad'] }] },
  { id: 'm6', author: { name: 'Mo Haddad' }, at: day(0, 9, 40), body: 'This one was removed.', deleted: true },
];

function Demo(p: { extra?: Partial<React.ComponentProps<typeof MessageList>>; items?: MessageListItem[] }) {
  const [items, setItems] = useState(() => (p.items ?? SAMPLE).map((m) => (m.deleted ? m : { ...m, menu: MENU })));
  const react = (id: string, emoji: string) =>
    setItems((now) =>
      now.map((m) => {
        if (m.id !== id) return m;
        const rs = m.reactions ?? [];
        const has = rs.find((r) => r.emoji === emoji);
        const next: MessageReaction[] = has
          ? rs.map((r) => (r.emoji === emoji ? { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) } : r)).filter((r) => r.count > 0)
          : [...rs, { emoji, count: 1, mine: true, by: ['You'] }];
        return { ...m, reactions: next };
      }),
    );
  return (
    <div style={{ display: 'flex', height: 360, border: '1px solid var(--sp-line)', borderRadius: 'var(--sp-radius-lg)' }}>
      <MessageList label="Launch notes" items={items} onReact={react} onOpenThread={() => {}} {...p.extra} />
    </div>
  );
}

export const MESSAGE_PAGES: Record<'sparrow.message-list@1' | 'sparrow.reaction-bar@1', Page> = {
  'sparrow.message-list@1': {
    group: 'Data',
    about: 'A timeline of messages by day and author. It follows new ones while the reader is at the end, and keeps its place while older ones load above.',
    demos: [
      { title: 'Messages', note: 'Right-click or long-press a message for its menu; the reaction chips toggle.', render: () => <Demo /> },
      { title: 'Unread', note: 'The line marks the first message not read, and the list opens there.', render: () => <Demo extra={{ unreadFrom: 'm4' }} /> },
      { title: 'Older ones', render: () => <Demo extra={{ hasOlder: true, onLoadOlder: () => {} }} /> },
      { title: 'Loading', render: () => <Demo items={[]} extra={{ loading: true }} /> },
      { title: 'Empty', render: () => <Demo items={[]} /> },
      { title: 'Error', render: () => <Demo items={[]} extra={{ error: { title: 'Could not load the messages', detail: 'The hub did not answer.', retry: () => {} } }} /> },
    ],
  },
  'sparrow.reaction-bar@1': {
    group: 'Data',
    about: 'The reactions under a message. A chip is a toggle; the add button offers a few common emoji.',
    demos: [
      {
        title: 'Reactions',
        render: () => {
          const [rs, setRs] = useState<MessageReaction[]>([
            { emoji: '👍', count: 3, mine: true, by: ['Ada Lindqvist', 'Grace Okafor', 'You'] },
            { emoji: '🎉', count: 1, mine: false, by: ['Mo Haddad'] },
          ]);
          return (
            <ReactionBar
              reactions={rs}
              onToggle={(e) =>
                setRs((now) => {
                  const has = now.find((r) => r.emoji === e);
                  if (!has) return [...now, { emoji: e, count: 1, mine: true }];
                  return now.map((r) => (r.emoji === e ? { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) } : r)).filter((r) => r.count > 0);
                })
              }
            />
          );
        },
      },
      { title: 'Read only', render: () => <ReactionBar reactions={[{ emoji: '🚀', count: 2, mine: false }]} /> },
    ],
  },
};
