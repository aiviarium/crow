/// <reference lib="dom" />
// The trail and the history arrows (docs/ui.md 5.7 and 5.8). Each draws what Nav computes (nav.trail(), nav.stops())
// and moves through the callbacks in it, so a shell passes the model and a playground can pass a made-up one. The
// levels, sections, entries and collections are in nav-parts.tsx.

import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { def } from './def.js';
import { Icon, IconButton } from './kit.js';
import type { MenuItem } from './nav.js';
import { SwitchMenu } from './nav-parts.js';
import { PointMenu } from './overlays.js';

export const Trail = def('sparrow.trail@1', (p) => {
  const last = p.crumbs[p.crumbs.length - 1];
  const up = [...p.crumbs].reverse().find((c) => c.go);
  return (
    <nav className="sp-trail" data-part="trail" aria-label={p.label ?? 'Trail'}>
      {up && (
        <span className="sp-trail__back">
          <IconButton icon="arrow-left" label={`Back to ${up.label}`} size="sm" onClick={() => up.go!()} />
        </span>
      )}
      <ol className="sp-trail__list">
        {p.crumbs.map((c) => (
          <li key={c.depth} className="sp-trail__crumb" data-current={c.current ? '' : undefined}>
            {c.go ? (
              <button type="button" className="sp-trail__link" onClick={() => c.go!()}>
                {c.icon && <Icon name={c.icon} size="sm" />}
                <span className="sp-trail__label">{c.label}</span>
              </button>
            ) : (
              <span className="sp-trail__here" aria-current="page">
                {c.icon && <Icon name={c.icon} size="sm" />}
                <span className="sp-trail__label">{c.label}</span>
              </span>
            )}
            {c.siblings && <SwitchMenu state={c.siblings} noun={c.noun ?? 'item'} className="sp-trail__switch" />}
          </li>
        ))}
      </ol>
      <span className="sp-trail__title" aria-hidden="true">
        {last?.label}
      </span>
    </nav>
  );
});

export const HistoryArrows = def('sparrow.history-arrows@1', (p) => {
  const [at, setAt] = useState<{ x: number; y: number; items: MenuItem[]; back?: HTMLElement | null }>();
  const list = (ev: ReactMouseEvent<HTMLSpanElement>, which: 'behind' | 'ahead') => {
    const stops = p[which];
    if (stops.length === 0) return;
    ev.preventDefault();
    const el = ev.currentTarget;
    const box = el.getBoundingClientRect();
    setAt({
      x: box.left,
      y: box.bottom + 4,
      back: el,
      items: stops.map((s) => ({ label: s.label, ...(s.icon ? { icon: s.icon } : {}), run: s.go })),
    });
  };
  return (
    <span className="sp-history" data-part="history-arrows">
      <span onContextMenu={(e) => list(e, 'behind')}>
        <IconButton icon="arrow-left" size="sm" label="Back" shortcut="mod+[" disabled={p.behind.length === 0} onClick={() => p.onBack()} />
      </span>
      <span onContextMenu={(e) => list(e, 'ahead')}>
        <IconButton icon="arrow-right" size="sm" label="Forward" shortcut="mod+]" disabled={p.ahead.length === 0} onClick={() => p.onForward()} />
      </span>
      <PointMenu at={at} onClose={() => setAt(undefined)} label="History" />
    </span>
  );
});
