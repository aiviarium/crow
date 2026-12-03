/// <reference lib="dom" />
// A handle that resizes the region beside it, for the workbench's side bar and panel regions. Unlike a split, the
// regions around it stay where they are in the tree when one comes or goes, so the editors are not drawn anew.

import { useRef, useState, type ReactElement } from 'react';

/** A size kept on the device under `key`. */
export function usePaneSize(key: string, initial: number): [number, (n: number) => void] {
  const [size, setSize] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(`sparrow.pane.${key}`));
      return Number.isFinite(v) && v > 0 ? v : initial;
    } catch {
      return initial;
    }
  });
  return [
    size,
    (n: number) => {
      setSize(n);
      try {
        localStorage.setItem(`sparrow.pane.${key}`, String(Math.round(n)));
      } catch {}
    },
  ];
}

export function Grip(p: {
  /** 'x' resizes a width, 'y' a height. */
  axis: 'x' | 'y';
  /** The region is before the grip (left or above) and grows away from it; otherwise after it. */
  before?: boolean;
  size: number;
  min: number;
  max: () => number;
  onSize: (n: number) => void;
  label: string;
}): ReactElement {
  const start = useRef<{ at: number; size: number } | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const clamp = (n: number) => Math.max(p.min, Math.min(p.max(), n));
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={p.label}
      aria-orientation={p.axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(p.size)}
      aria-valuemin={p.min}
      className="sp-grip"
      data-axis={p.axis}
      data-dragging={dragging ? '' : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { at: p.axis === 'x' ? e.clientX : e.clientY, size: p.size };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const d = (p.axis === 'x' ? e.clientX : e.clientY) - s.at;
        p.onSize(clamp(s.size + (p.before ? d : -d)));
      }}
      onPointerUp={() => {
        start.current = undefined;
        setDragging(false);
      }}
      onPointerCancel={() => {
        start.current = undefined;
        setDragging(false);
      }}
      onKeyDown={(e) => {
        const grow = p.axis === 'x' ? (p.before ? 'ArrowRight' : 'ArrowLeft') : p.before ? 'ArrowDown' : 'ArrowUp';
        const shrink = p.axis === 'x' ? (p.before ? 'ArrowLeft' : 'ArrowRight') : p.before ? 'ArrowUp' : 'ArrowDown';
        if (e.key === grow) p.onSize(clamp(p.size + 16));
        else if (e.key === shrink) p.onSize(clamp(p.size - 16));
        else return;
        e.preventDefault();
      }}
    />
  );
}
