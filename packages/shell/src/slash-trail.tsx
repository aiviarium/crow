/// <reference lib="dom" />
// The way here as one line of names and slashes, as the immersive bar and the workbench's side bar draw it. Each name
// that is not the current one goes there; each slash cuts the path after what is before it and goes there. The thing
// a switcher belongs to carries it after its name.

import type { ReactElement } from 'react';
import { cx } from '@crow/kit/common.js';
import { Icon } from '@crow/kit/kit.js';
import { SwitchMenu } from '@crow/kit/nav-parts.js';
import type { Crumb } from '@crow/kit/nav.js';

export function Slash(p: { to: string; go?: () => void }): ReactElement {
  if (!p.go)
    return (
      <span className="sp-imm__slash" aria-hidden="true">
        /
      </span>
    );
  const go = p.go;
  return (
    <button type="button" className="sp-imm__slash" tabIndex={-1} aria-label={`Go to ${p.to}`} data-tip={p.to} onClick={() => go()} data-nav="">
      /
    </button>
  );
}

export function SlashTrail(p: {
  crumbs: readonly Crumb[];
  /** A slash before the first name that goes home. */
  home?: () => void;
  /** Where the slash after the last name goes, when the last name is the current place: its first page. */
  last?: () => void;
  /** Draws a slash after the last name. Default true. */
  trailing?: boolean;
  className?: string;
  label?: string;
}): ReactElement {
  const n = p.crumbs.length;
  return (
    <nav className={cx('sp-trail', 'sp-imm__crumbs', p.className)} aria-label={p.label ?? 'Location'}>
      {p.home ? <Slash to="Home" go={p.home} /> : null}
      <ol className="sp-trail__list">
        {p.crumbs.map((cr, i) => (
          <li key={cr.depth} className="sp-trail__crumb" data-current={cr.current ? '' : undefined}>
            {cr.go ? (
              <button type="button" className="sp-trail__link" onClick={() => cr.go!()} data-nav="">
                {cr.icon ? <Icon name={cr.icon} size="sm" /> : null}
                <span className="sp-trail__label">{cr.label}</span>
              </button>
            ) : (
              <span className="sp-trail__here">
                {cr.icon ? <Icon name={cr.icon} size="sm" /> : null}
                <span className="sp-trail__label">{cr.label}</span>
              </span>
            )}
            {cr.siblings ? <SwitchMenu state={cr.siblings} noun={cr.noun ?? 'item'} className="sp-trail__switch" /> : null}
            {i < n - 1 || p.trailing !== false ? <Slash to={cr.label} go={cr.go ?? (cr.current ? p.last : undefined)} /> : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
