/// <reference lib="dom" />
// sparrow.terminal@1 (docs/ui.md section 3): a terminal any module can show, over herdr core's attach semantics
// (terminal-stream.ts). It draws with an emulator loaded on first use (terminal-xterm.ts), takes every key while
// focused, fits its pane, and keeps the stream's flow control: credit only for bytes it has drawn.

import { For, Show, createSignal, onSettled, untrack } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { def } from './def.js';
import { IconButton } from './kit.js';
import { itemMenu } from './menus.js';
import { phone } from './phone.js';
import type { MenuItem } from './nav.js';
import type { Emulator, EmulatorOptions } from './terminal-xterm.js';
import type { TerminalStream } from './terminal-stream.js';

export { FRAME, encodeFrame, frameReader, hcFrames, type ByteChannel, type TerminalProps, type TerminalStream } from './terminal-stream.js';

type Theme = EmulatorOptions['theme'];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'] as const;

/** The --sp-term-* palette and the monospace font, as the element sees them (so both themes and overrides apply). */
export function terminalLook(el: Element): { theme: Theme; fontFamily: string; fontSize: number } {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  const theme: Record<string, string> = {
    background: v('--sp-term-bg'),
    foreground: v('--sp-term-fg'),
    cursor: v('--sp-term-cursor'),
    cursorAccent: v('--sp-term-bg'),
    selectionBackground: v('--sp-term-selection'),
  };
  ANSI.forEach((name, i) => { const c = v(`--sp-term-${i}`); if (c) theme[name] = c; });
  for (const k of Object.keys(theme)) if (!theme[k]) delete theme[k];
  const size = parseFloat(v('--sp-term-font-size')) || 13;
  return { theme: theme as Theme, fontFamily: v('--sp-mono') || 'monospace', fontSize: size };
}

/** Emulator loader; tests swap it. */
export let loadEmulator: (el: HTMLElement, o: EmulatorOptions) => Promise<Emulator> = async (el, o) => (await import('./terminal-xterm.js')).createEmulator(el, o);
export function setEmulatorLoader(f: typeof loadEmulator): void { loadEmulator = f; }

/** The phone key row: what each key sends, with Ctrl and Alt as sticky modifiers. */
export const KEY_ROW: readonly { label: string; send?: string; mod?: 'ctrl' | 'alt'; name: string }[] = [
  { label: 'Esc', send: '\x1b', name: 'Escape' },
  { label: 'Tab', send: '\t', name: 'Tab' },
  { label: 'Ctrl', mod: 'ctrl', name: 'Control' },
  { label: 'Alt', mod: 'alt', name: 'Alt' },
  { label: '←', send: '\x1b[D', name: 'Left' },
  { label: '↑', send: '\x1b[A', name: 'Up' },
  { label: '↓', send: '\x1b[B', name: 'Down' },
  { label: '→', send: '\x1b[C', name: 'Right' },
  { label: '|', send: '|', name: 'Bar' },
  { label: '~', send: '~', name: 'Tilde' },
  { label: '/', send: '/', name: 'Slash' },
];

/** Applies sticky modifiers to one key's bytes: Ctrl turns a letter into its control code, Alt prefixes Esc. */
export function withModifiers(s: string, ctrl: boolean, alt: boolean): string {
  let out = s;
  if (ctrl && out.length === 1) {
    const c = out.toUpperCase().charCodeAt(0);
    if (c >= 64 && c <= 95) out = String.fromCharCode(c - 64);
    else if (out === ' ') out = '\x00';
  }
  return alt ? '\x1b' + out : out;
}

/** OSC 52: "c;<base64>" sets the clipboard; "?" asks for it, which is never answered. */
export function osc52Text(data: string): string | undefined {
  const i = data.indexOf(';');
  const b64 = i < 0 ? '' : data.slice(i + 1);
  if (!b64 || b64 === '?') return undefined;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

/** OSC 7: file://host/path, to the path. */
export function osc7Path(data: string): string | undefined {
  try {
    const u = new URL(data);
    return u.protocol === 'file:' ? decodeURIComponent(u.pathname) : undefined;
  } catch {
    return undefined;
  }
}

const enc = new TextEncoder();

/** The emulator's own stylesheet (copied next to this module by the build), once per document. */
function emulatorStyles(doc: Document): void {
  if (doc.querySelector('link[data-sparrow-terminal]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./xterm.css', import.meta.url).href;
  link.dataset.sparrowTerminal = '';
  doc.head.appendChild(link);
}

export const Terminal = def('sparrow.terminal@1', (p) => {
  let host!: HTMLDivElement;
  let screen!: HTMLDivElement;
  let em: Emulator | undefined;
  // Read once: a stream is a live connection, and a prop written as a call would make a new one on every read.
  const stream = untrack(() => p.stream);
  const [ready, setReady] = createSignal(false);
  const [closed, setClosed] = createSignal<string | undefined>();
  const [searching, setSearching] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [ctrl, setCtrl] = createSignal(false);
  const [alt, setAlt] = createSignal(false);
  const showKeys = () => (p.keyRow ?? phone()) && !stream.observe;

  const send = (data: string | Uint8Array, automatic: boolean) => {
    if (stream.observe) return;
    stream.input(typeof data === 'string' ? enc.encode(data) : data, automatic);
  };
  const openLink = (url: string) => {
    if (!/^(https?|mailto):/i.test(url)) return;
    if (p.onLink) p.onLink(url);
    else window.open(url, '_blank', 'noopener');
  };

  onSettled(() => {
    let disposed = false;
    const offs: (() => void)[] = [];
    emulatorStyles(host.ownerDocument);
    const look = terminalLook(host);
    void loadEmulator(screen, {
      ...look,
      fontSize: untrack(() => p.fontSize) ?? look.fontSize,
      scrollback: untrack(() => p.scrollback) ?? 10000,
      observe: Boolean(stream.observe),
      onLink: openLink,
    }).then((e) => {
      if (disposed) { e.dispose(); return; }
      em = e;
      e.onInput((d, automatic) => {
        if (!automatic && (ctrl() || alt()) && typeof d === 'string') {
          d = withModifiers(d, ctrl(), alt());
          setCtrl(false);
          setAlt(false);
        }
        send(d, automatic);
      });
      e.onTitle((t) => p.onTitle?.(t));
      e.onOsc(7, (d) => { const c = osc7Path(d); if (c) p.onCwd?.(c); return true; });
      e.onOsc(52, (d) => {
        const text = osc52Text(d);
        if (text !== undefined && p.confirmClipboard) {
          void p.confirmClipboard(text).then((ok) => { if (ok) void navigator.clipboard?.writeText(text).catch(() => {}); });
        }
        return true; // handled: never set without asking, never answer a read
      });
      offs.push(stream.onData((bytes) => e.write(bytes, () => stream.credit(bytes.length))));
      if (stream.onClose) offs.push(stream.onClose((r) => setClosed(r ?? 'ended')));
      if (stream.onResize) offs.push(stream.onResize((c, r) => { if (stream.observe) e.resize(c, r); }));
      const fit = () => {
        if (stream.observe) return;
        const s = e.fit();
        if (s) stream.resize(s.cols, s.rows);
      };
      const first = e.fit();
      if (!stream.observe) stream.resize(first?.cols ?? e.cols, first?.rows ?? e.rows);
      const ro = new ResizeObserver(() => fit());
      ro.observe(screen);
      offs.push(() => ro.disconnect());
      // A theme switch restyles the page: follow it.
      const mo = new MutationObserver(() => { const l = terminalLook(host); e.setTheme(l.theme, l.fontFamily, untrack(() => p.fontSize) ?? l.fontSize); });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      offs.push(() => mo.disconnect());
      setReady(true);
      if (untrack(() => p.autoFocus)) e.focus();
    }, (err: unknown) => {
      if (!disposed) setClosed(err instanceof Error ? err.message : String(err));
    });
    return () => {
      disposed = true;
      for (const f of offs) f();
      em?.dispose();
      em = undefined;
    };
  });

  // Every key typed into the terminal is the program's, Esc included: none reaches the shell's bindings or the
  // Esc stack (docs/ui.md 5.14).
  const keys = (e: KeyboardEvent) => e.stopPropagation();

  const menu = (): MenuItem[] => [
    { label: 'Copy', icon: 'copy', disabled: !em?.hasSelection(), run: () => { const s = em?.selection(); if (s) void navigator.clipboard?.writeText(s); } },
    ...(stream.observe ? [] : [{ label: 'Paste', icon: 'clipboard', run: () => void navigator.clipboard?.readText().then((t) => t && em?.paste(t)) }]),
    { label: 'Select all', run: () => em?.selectAll() },
    { label: 'Find', icon: 'search', run: () => setSearching(true) },
    { label: 'Clear', run: () => em?.clear() },
  ];

  const find = (back = false) => {
    const q = query();
    if (q) back ? em?.findPrevious(q) : em?.findNext(q);
  };

  return (
    <div
      ref={host}
      class="sp-terminal"
      data-part="terminal"
      data-ready={ready() ? '' : undefined}
      data-observe={stream.observe ? '' : undefined}
      data-closed={closed() !== undefined ? '' : undefined}
      onKeyDown={keys}
      onFocusIn={() => stream.focus(true)}
      onFocusOut={(e: FocusEvent) => { if (!host.contains(e.relatedTarget as Node | null)) stream.focus(false); }}
    >
      <Show when={searching()}>
        <div class="sp-terminal__search" data-slot="search">
          <input
            class="sp-input"
            type="search"
            aria-label="Find in terminal"
            placeholder="Find"
            value={query()}
            onInput={(e) => { setQuery(e.currentTarget.value); find(); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); }
              if (e.key === 'Escape') { e.preventDefault(); setSearching(false); em?.clearSearch(); em?.focus(); }
            }}
            // After the menu that opened it has put focus back where it was.
            ref={(el) => setTimeout(() => requestAnimationFrame(() => el.focus()), 0)}
          />
          <IconButton icon="chevron-up" size="sm" label="Previous match" onClick={() => find(true)} />
          <IconButton icon="chevron-down" size="sm" label="Next match" onClick={() => find()} />
          <IconButton icon="x" size="sm" label="Close find" onClick={() => { setSearching(false); em?.clearSearch(); em?.focus(); }} />
        </div>
      </Show>
      <div ref={(el) => { screen = el; itemMenu(menu, { label: p.label })(el); }} class="sp-terminal__screen" data-slot="screen" role="region" aria-label={p.label} />
      <Show when={closed()}>
        {(r) => (
          <div class="sp-terminal__closed" data-slot="closed" role="status">
            {r() === 'ended' ? 'The terminal ended.' : r()}
          </div>
        )}
      </Show>
      <Show when={showKeys()}>
        <div class="sp-terminal__keys" data-slot="keys" role="toolbar" aria-label="Terminal keys">
          <For each={KEY_ROW}>
            {(k) => (
              <button
                type="button"
                class="sp-terminal__key"
                aria-label={k.name}
                aria-pressed={k.mod ? String(k.mod === 'ctrl' ? ctrl() : alt()) as 'true' | 'false' : undefined}
                onPointerDown={(e: PointerEvent) => e.preventDefault()}
                onClick={() => {
                  if (k.mod === 'ctrl') return setCtrl(!ctrl());
                  if (k.mod === 'alt') return setAlt(!alt());
                  send(withModifiers(k.send!, ctrl(), alt()), false);
                  setCtrl(false);
                  setAlt(false);
                  em?.focus();
                }}
              >
                {k.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  ) as JSX.Element;
});
