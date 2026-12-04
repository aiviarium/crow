/// <reference lib="dom" />
// The performance readout: frames per second, the round trip to the hub and the transport, under the brand.
// Whether it shows is a per-window display preference, kept in localStorage and applied at once.

const KEY = 'sparrow.ui.perf';
const EVENT = 'sparrow:perf';

/** Whether the readout is on in this window. */
export function perfOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Turns the readout on or off in this window, and tells every mounted readout. */
export function setPerfOn(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the change still applies until the window reloads.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
}

export interface PerfSource {
  /** The live session's round trip in milliseconds, or undefined while offline or unsupported. */
  roundTrip(): Promise<number> | undefined;
  /** 'WT', 'WS', 'WT-Bridge' or 'OFFLINE'. */
  transport(): string;
}

/** Draws the readout into el while it is on; returns a function that stops it. */
export function mountPerf(el: HTMLElement, src: PerfSource): () => void {
  let on = false;
  let raf = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let frames = 0;
  let since = performance.now();
  let fps = 0;
  let rtt: number | undefined;
  let rttFailed = false;
  let worst = 0;

  const draw = () => {
    const ms = rtt === undefined ? (rttFailed ? '—' : '…') : String(Math.round(rtt));
    el.innerHTML = `<span data-tip="Frames drawn in the last second"><b>${fps}</b> fps</span>`
      + `<span data-tip="Round trip to the hub, measured with a Ping"><b>${ms}</b> ms</span>`
      + `<span data-tip="The longest gap between two frames in the last second"><b>${Math.round(worst)}</b> ms max</span>`
      + `<span data-tip="Transport">${src.transport()}</span>`;
  };
  let last = performance.now();
  const frame = (now: number) => {
    frames++;
    worst = Math.max(worst, now - last);
    last = now;
    if (now - since >= 1000) {
      fps = Math.round((frames * 1000) / (now - since));
      frames = 0;
      since = now;
      draw();
      worst = 0;
    }
    raf = requestAnimationFrame(frame);
  };
  const measure = () => {
    const p = src.roundTrip();
    if (!p) {
      rtt = undefined;
      rttFailed = true;
      return;
    }
    p.then(
      (ms) => {
        rtt = ms;
        rttFailed = false;
      },
      () => {
        rtt = undefined;
        rttFailed = true;
      },
    );
  };
  const start = () => {
    if (on) return;
    on = true;
    el.hidden = false;
    frames = 0;
    since = last = performance.now();
    draw();
    raf = requestAnimationFrame(frame);
    measure();
    timer = setInterval(measure, 2000);
  };
  const stop = () => {
    if (!on) return;
    on = false;
    el.hidden = true;
    cancelAnimationFrame(raf);
    if (timer) clearInterval(timer);
  };
  const onToggle = (ev: Event) => ((ev as CustomEvent<boolean>).detail ? start() : stop());
  window.addEventListener(EVENT, onToggle);
  if (perfOn()) start();
  else el.hidden = true;
  return () => {
    stop();
    window.removeEventListener(EVENT, onToggle);
  };
}
