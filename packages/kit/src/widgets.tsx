/// <reference lib="dom" />
// Widgets (docs/ui.md section 3): a small card (WidgetCard, since Widget is the registry's type in nav.ts) with one live reading, and the live parts that go in it (a
// sparkline, a gauge, a ring, an uptime strip, meters). Ported from Nocturne's Widget family. A widget board is
// the shell's, not the kit's.

import type { CSSProperties, ReactNode } from 'react';
import { Meter } from '@base-ui/react/meter';
import { def } from './def.js';
import type { Hue } from './types.js';

const pct = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

/** The colours meters take in turn when they name none: the label hues, so neighbours differ. */
export const PART_HUES: (Hue | 'accent')[] = ['accent', 'sky', 'orchid', 'amber', 'teal', 'ember', 'rose', 'mint'];
const hueVar = (h: Hue | 'accent' | undefined, i: number) => {
  const hue = h ?? PART_HUES[i % PART_HUES.length]!;
  return hue === 'accent' ? 'var(--sp-accent-text)' : `var(--sp-hue-${hue})`;
};

export const WidgetCard = def('sparrow.widget@1', (p) => {
  const size = p.size ?? 'md';
  const unit = p.unit ? <span className="sp-widget__unit">{p.unit}</span> : null;
  const lead =
    p.figure !== undefined ? (
      <span className="sp-widget__figure">
        {p.figure}
        {unit}
      </span>
    ) : p.title ? (
      <span className="sp-widget__title">{p.title}</span>
    ) : null;
  const value =
    p.value !== undefined ? (
      <span className="sp-widget__value">
        {p.value}
        {p.figure === undefined && unit}
      </span>
    ) : null;
  const body: ReactNode =
    size === 'row' ? (
      <>
        {p.children}
        {lead}
        {value}
      </>
    ) : (
      <>
        {p.title && p.figure !== undefined && <span className="sp-widget__eyebrow">{p.title}</span>}
        {(p.title || p.figure !== undefined || p.value !== undefined) && (
          <div className="sp-widget__head">
            {lead}
            {value}
          </div>
        )}
        {p.children}
        {p.axis && p.axis.length > 0 && (
          <div className="sp-widget__axis" aria-hidden="true">
            {p.axis.map((mark, i) => (
              <span key={i}>{mark}</span>
            ))}
          </div>
        )}
        {p.caption && <span className="sp-widget__caption">{p.caption}</span>}
        {size === 'lg' && p.foot}
      </>
    );

  if (p.onOpen) {
    return (
      <button
        type="button"
        className="sp-widget sp-widget--open"
        data-part="widget"
        data-hue={p.hue ?? 'accent'}
        data-size={size}
        aria-label={p.label}
        onClick={() => p.onOpen?.()}
      >
        {body}
      </button>
    );
  }
  return (
    <div
      className="sp-widget"
      data-part="widget"
      data-hue={p.hue ?? 'accent'}
      data-size={size}
      role={p.label ? 'group' : undefined}
      aria-label={p.label}
    >
      {body}
    </div>
  );
});

export const Sparkline = def('sparrow.sparkline@1', (p) => {
  const max = Math.max(1, ...p.values.map((v) => Math.abs(v)));
  return (
    <div
      className="sp-spark"
      data-part="sparkline"
      data-variant={p.variant === 'wave' ? 'wave' : undefined}
      role="img"
      aria-label={p.label}
    >
      {p.values.map((v, i) => (
        <span key={i} className="sp-spark__bar" style={{ height: `${Math.max(8, (Math.abs(v) / max) * 100)}%` }} />
      ))}
    </div>
  );
});

export const Gauge = def('sparrow.gauge@1', (p) => {
  const v = pct(p.value);
  return (
    <Meter.Root className="sp-gauge" data-part="gauge" value={v} aria-label={p.label}>
      <svg viewBox="0 0 220 64" preserveAspectRatio="none" className="sp-gauge__svg" aria-hidden="true">
        <path className="sp-gauge__track" pathLength={100} d="M10 58 Q110 -18 210 58" />
        <path className="sp-gauge__fill" pathLength={100} d="M10 58 Q110 -18 210 58" strokeDasharray={`${v} 200`} />
      </svg>
      <span className="sp-gauge__value" aria-hidden="true">
        {p.display ?? `${Math.round(v)}%`}
      </span>
    </Meter.Root>
  );
});

export const Ring = def('sparrow.ring@1', (p) => {
  const r = 15.5;
  const length = 2 * Math.PI * r;
  const v = pct(p.value);
  return (
    <Meter.Root className="sp-ring" data-part="ring" data-size={p.size ?? 'sm'} value={v} aria-label={p.label}>
      <svg viewBox="0 0 36 36" className="sp-ring__svg" aria-hidden="true">
        <circle className="sp-ring__track" cx="18" cy="18" r={r} />
        <circle className="sp-ring__fill" cx="18" cy="18" r={r} strokeDasharray={`${(v / 100) * length} ${length}`} />
      </svg>
      {p.size === 'md' && (
        <span className="sp-ring__value" aria-hidden="true">
          {Math.round(v)}
        </span>
      )}
    </Meter.Root>
  );
});

export const Uptime = def('sparrow.uptime@1', (p) => (
  <div className="sp-uptime" data-part="uptime" role="img" aria-label={p.label}>
    {p.days.map((d, i) => (
      <span key={i} className="sp-uptime__cell" data-state={d} />
    ))}
  </div>
));

export const Meters = def('sparrow.meters@1', (p) => (
  <div className="sp-meters" data-part="meters" role="group" aria-label={p.label}>
    {p.items.map((m, i) => (
      <Meter.Root
        key={`${i}:${m.label}`}
        className="sp-meters__row"
        value={pct(m.value)}
        style={{ '--sp-part': hueVar(m.hue, i) } as CSSProperties}
      >
        <Meter.Label className="sp-meters__label">{m.label}</Meter.Label>
        <Meter.Track className="sp-meters__track">
          <Meter.Indicator className="sp-meters__bar" />
        </Meter.Track>
        {m.display ? <span className="sp-meters__value">{m.display}</span> : <Meter.Value className="sp-meters__value" />}
      </Meter.Root>
    ))}
  </div>
));
