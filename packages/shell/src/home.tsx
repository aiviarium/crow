/// <reference lib="dom" />
// Home: the root's dashboard, a board of the widgets modules contribute, each drawn as a card. Which widgets show and
// where is the person's to arrange later; for now it is every widget, in their order.

import type { ReactElement } from 'react';
import { Guarded } from '@crow/kit/area.js';
import { Empty } from '@crow/kit/kit.js';
import type { Entry } from '@crow/kit/nav.js';
import { root, useContributions } from '@crow/kit/root.js';

/** The dashboard Home shows. `quiet` draws nothing while there is nothing on it, where Home has more under it. */
export function HomeBoard(p: { quiet?: boolean }): ReactElement | null {
  const c = root.contributions;
  useContributions(c);
  const widgets = c.widgets.list().filter((w) => w.forms.includes('card'));
  if (!widgets.length) return p.quiet ? null : <Empty icon="home" title="Nothing on Home yet" />;
  return (
    <div className="sp-home" data-part="home">
      {widgets.map((w) => (
        <section key={w.id} className="sp-home__cell" aria-label={w.label}>
          <Guarded component={w.render} props={{ form: 'card' as const }} what={w.label} />
        </section>
      ))}
    </div>
  );
}

/** Entries without Home's own page, for a home that is the root itself (immersive's). */
export function withoutHome(entries: readonly Entry[]): Entry[] {
  return entries.flatMap((e): Entry[] => {
    if (e.kind === 'section') {
      const rest = withoutHome(e.entries);
      return rest.length ? [{ ...e, entries: rest }] : [];
    }
    return e.kind === 'page' && e.purpose === 'home' ? [] : [e];
  });
}
