/// <reference lib="dom" />
// Widgets (docs/ui.md section 3): a small card (WidgetCard, since Widget is the registry's type in nav.ts) with one live reading, and the live parts that go in it (a
// sparkline, a gauge, a ring, an uptime strip, meters). Ported from Nocturne's Widget family. A widget board is
// the shell's, not the kit's.

import { For, Show } from 'solid-js';
import { Meter as MeterRoot, MeterIndicator, MeterLabel, MeterTrack, MeterValue } from '@ui-sdk/solid/meter';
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
  const size = () => p.size ?? 'md';
  const unit = () => (
    <Show when={p.unit}>
      <span class="sp-widget__unit">{p.unit}</span>
    </Show>
  );
  const lead = () => (
    <Show when={p.figure !== undefined} fallback={<Show when={p.title}><span class="sp-widget__title">{p.title}</span></Show>}>
      <span class="sp-widget__figure">
        {p.figure}
        {unit()}
      </span>
    </Show>
  );
  const value = () => (
    <Show when={p.value !== undefined}>
      <span class="sp-widget__value">
        {p.value}
        <Show when={p.figure === undefined}>{unit()}</Show>
      </span>
    </Show>
  );
  const body = () => (
    <Show
      when={size() !== 'row'}
      fallback={
        <>
          {p.children}
          {lead()}
          {value()}
        </>
      }
    >
      <Show when={p.title && p.figure !== undefined}>
        <span class="sp-widget__eyebrow">{p.title}</span>
      </Show>
      <Show when={p.title || p.figure !== undefined || p.value !== undefined}>
        <div class="sp-widget__head">
          {lead()}
          {value()}
        </div>
      </Show>
      {p.children}
      <Show when={p.axis?.length}>
        <div class="sp-widget__axis" aria-hidden="true">
          <For each={p.axis}>{(mark) => <span>{mark}</span>}</For>
        </div>
      </Show>
      <Show when={p.caption}>
        <span class="sp-widget__caption">{p.caption}</span>
      </Show>
      <Show when={size() === 'lg'}>{p.foot}</Show>
    </Show>
  );
  return (
    <Show
      when={p.onOpen}
      fallback={
        <div class="sp-widget" data-part="widget" data-hue={p.hue ?? 'accent'} data-size={size()} role={p.label ? 'group' : undefined} aria-label={p.label}>
          {body()}
        </div>
      }
    >
      <button type="button" class="sp-widget sp-widget--open" data-part="widget" data-hue={p.hue ?? 'accent'} data-size={size()} aria-label={p.label} onClick={() => p.onOpen?.()}>
        {body()}
      </button>
    </Show>
  );
});

export const Sparkline = def('sparrow.sparkline@1', (p) => {
  const max = () => Math.max(1, ...p.values.map((v) => Math.abs(v)));
  return (
    <div class="sp-spark" data-part="sparkline" data-variant={p.variant === 'wave' ? 'wave' : undefined} role="img" aria-label={p.label}>
      <For each={p.values}>{(v) => <span class="sp-spark__bar" style={{ height: `${Math.max(8, (Math.abs(v) / max()) * 100)}%` }} />}</For>
    </div>
  );
});

export const Gauge = def('sparrow.gauge@1', (p) => (
  <MeterRoot class="sp-gauge" data-part="gauge" value={pct(p.value)} aria-label={p.label}>
    <svg viewBox="0 0 220 64" preserveAspectRatio="none" class="sp-gauge__svg" aria-hidden="true">
      <path class="sp-gauge__track" pathLength="100" d="M10 58 Q110 -18 210 58" />
      <path class="sp-gauge__fill" pathLength="100" d="M10 58 Q110 -18 210 58" stroke-dasharray={`${pct(p.value)} 200`} />
    </svg>
    <span class="sp-gauge__value" aria-hidden="true">
      {p.display ?? `${Math.round(pct(p.value))}%`}
    </span>
  </MeterRoot>
));

export const Ring = def('sparrow.ring@1', (p) => {
  const r = 15.5;
  const length = 2 * Math.PI * r;
  return (
    <MeterRoot class="sp-ring" data-part="ring" data-size={p.size ?? 'sm'} value={pct(p.value)} aria-label={p.label}>
      <svg viewBox="0 0 36 36" class="sp-ring__svg" aria-hidden="true">
        <circle class="sp-ring__track" cx="18" cy="18" r={r} />
        <circle class="sp-ring__fill" cx="18" cy="18" r={r} stroke-dasharray={`${(pct(p.value) / 100) * length} ${length}`} />
      </svg>
      <Show when={p.size === 'md'}>
        <span class="sp-ring__value" aria-hidden="true">
          {Math.round(pct(p.value))}
        </span>
      </Show>
    </MeterRoot>
  );
});

export const Uptime = def('sparrow.uptime@1', (p) => (
  <div class="sp-uptime" data-part="uptime" role="img" aria-label={p.label}>
    <For each={p.days}>{(d) => <span class="sp-uptime__cell" data-state={d} />}</For>
  </div>
));

export const Meters = def('sparrow.meters@1', (p) => (
  <div class="sp-meters" data-part="meters" role="group" aria-label={p.label}>
    <For each={p.items}>
      {(m, i) => (
        <MeterRoot class="sp-meters__row" value={pct(m.value)} style={{ '--sp-part': hueVar(m.hue, i()) }}>
          <MeterLabel class="sp-meters__label">{m.label}</MeterLabel>
          <MeterTrack class="sp-meters__track">
            <MeterIndicator class="sp-meters__bar" />
          </MeterTrack>
          <Show when={m.display} fallback={<MeterValue class="sp-meters__value" />}>
            <span class="sp-meters__value">{m.display}</span>
          </Show>
        </MeterRoot>
      )}
    </For>
  </div>
));
