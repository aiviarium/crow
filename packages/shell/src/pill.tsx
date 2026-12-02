/// <reference lib="dom" />
// The corner pill of an app that owns the window (mountSwitcher).

import type { ReactElement } from 'react';
import { BRAND, cx } from '@crow/kit/common.js';
import { cell, useCell, type Cell } from '@crow/kit/cell.js';
import { Kbd } from '@crow/kit/primitives.js';
import { dotFor } from './workbench.js';

const NOT_HIDDEN = cell(false);

export interface PillProps {
  status: Cell<string>;
  /** While the shell is in front. */
  hidden?: Cell<boolean>;
  onOpen: () => void;
}

/** The corner pill of an app that owns the window: Crow, its status, and Ctrl+. to tab out. */
export function SwitcherPill(p: PillProps): ReactElement {
  const status = useCell(p.status);
  const hidden = useCell(p.hidden ?? NOT_HIDDEN);
  return (
    <button type="button" className="sp-ui sp-fab" title="Crow (Ctrl+.)" hidden={hidden} onClick={() => p.onOpen()}>
      <img src={BRAND.pixel} alt="" />
      <span className={cx('sp-dot', dotFor(status))} />
      <span>Crow</span>
      <Kbd keys="mod+." />
    </button>
  );
}
