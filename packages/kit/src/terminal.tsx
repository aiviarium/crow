/// <reference lib="dom" />
// sparrow.terminal@1 (docs/ui.md section 3): a terminal any module can show, over herdr core's attach semantics
// (terminal-stream.ts). It draws with an emulator loaded on first use (terminal-xterm.ts), takes every key while
// focused, fits its pane, and keeps the stream's flow control: credit only for bytes it has drawn.

import { useCallback, useEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { def } from './def.js';
import { IconButton } from './kit.js';
import { itemMenu } from './menus.js';
import { usePhone } from './phone.js';
import type { MenuItem } from './nav.js';
import type { Emulator, EmulatorOptions } from './terminal-xterm.js';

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
  ANSI.forEach((name, i) => {
    const c = v(`--sp-term-${i}`);
    if (c) theme[name] = c;
  });
  for (const k of Object.keys(theme)) if (!theme[k]) delete theme[k];
  const size = parseFloat(v('--sp-term-font-size')) || 13;
  return { theme: theme as Theme, fontFamily: v('--sp-mono') || 'monospace', fontSize: size };
}

/** Emulator loader; tests swap it. */
export let loadEmulator: (el: HTMLElement, o: EmulatorOptions) => Promise<Emulator> = async (el, o) => (await import('./terminal-xterm.js')).createEmulator(el, o);
export function setEmulatorLoader(f: typeof loadEmulator): void {
  loadEmulator = f;
}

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
  const hostRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const emRef = useRef<Emulator | undefined>(undefined);
  // Read once: a stream is a live connection, and a prop written as a call would make a new one on every read.
  const [stream] = useState(() => p.stream);
  const propsRef = useRef(p);
  propsRef.current = p;

  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [ctrl, setCtrl] = useState(false);
  const [alt, setAlt] = useState(false);
  const ctrlRef = useRef(false);
  const altRef = useRef(false);

  const onPhone = usePhone();
  const showKeys = (p.keyRow ?? onPhone) && !stream.observe;

  const updateCtrl = (next: boolean) => {
    ctrlRef.current = next;
    setCtrl(next);
  };
  const updateAlt = (next: boolean) => {
    altRef.current = next;
    setAlt(next);
  };

  const send = useCallback(
    (data: string | Uint8Array, automatic: boolean) => {
      if (stream.observe) return;
      stream.input(typeof data === 'string' ? enc.encode(data) : data, automatic);
    },
    [stream],
  );

  useEffect(() => {
    const host = hostRef.current;
    const screen = screenRef.current;
    if (!host || !screen) return;

    let disposed = false;
    const offs: (() => void)[] = [];
    emulatorStyles(host.ownerDocument);
    const look = terminalLook(host);

    const openLink = (url: string) => {
      if (!/^(https?|mailto):/i.test(url)) return;
      if (propsRef.current.onLink) propsRef.current.onLink(url);
      else window.open(url, '_blank', 'noopener');
    };

    void loadEmulator(screen, {
      ...look,
      fontSize: propsRef.current.fontSize ?? look.fontSize,
      scrollback: propsRef.current.scrollback ?? 10000,
      observe: Boolean(stream.observe),
      onLink: openLink,
    }).then(
      (e) => {
        if (disposed) {
          e.dispose();
          return;
        }
        emRef.current = e;
        e.onInput((d, automatic) => {
          if (!automatic && (ctrlRef.current || altRef.current) && typeof d === 'string') {
            d = withModifiers(d, ctrlRef.current, altRef.current);
            updateCtrl(false);
            updateAlt(false);
          }
          send(d, automatic);
        });
        e.onTitle((t) => propsRef.current.onTitle?.(t));
        e.onOsc(7, (d) => {
          const c = osc7Path(d);
          if (c) propsRef.current.onCwd?.(c);
          return true;
        });
        e.onOsc(52, (d) => {
          const text = osc52Text(d);
          if (text !== undefined && propsRef.current.confirmClipboard) {
            void propsRef.current.confirmClipboard(text).then((ok) => {
              if (ok) void navigator.clipboard?.writeText(text).catch(() => {});
            });
          }
          return true; // handled: never set without asking, never answer a read
        });
        offs.push(stream.onData((bytes) => e.write(bytes, () => stream.credit(bytes.length))));
        if (stream.onClose) offs.push(stream.onClose((r) => setClosed(r ?? 'ended')));
        if (stream.onResize) {
          offs.push(
            stream.onResize((c, r) => {
              if (stream.observe) e.resize(c, r);
            }),
          );
        }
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
        const mo = new MutationObserver(() => {
          const l = terminalLook(host);
          e.setTheme(l.theme, l.fontFamily, propsRef.current.fontSize ?? l.fontSize);
        });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        offs.push(() => mo.disconnect());
        setReady(true);
        if (propsRef.current.autoFocus) e.focus();
      },
      (err: unknown) => {
        if (!disposed) setClosed(err instanceof Error ? err.message : String(err));
      },
    );

    return () => {
      disposed = true;
      for (const f of offs) f();
      emRef.current?.dispose();
      emRef.current = undefined;
    };
  }, [stream, send]);

  useEffect(() => {
    if (!searching) return;
    // After the menu that opened it has put focus back where it was.
    const t = setTimeout(() => requestAnimationFrame(() => searchInputRef.current?.focus()), 0);
    return () => clearTimeout(t);
  }, [searching]);

  // Every key typed into the terminal is the program's, Esc included: none reaches the shell's bindings or the
  // Esc stack (docs/ui.md 5.14).
  const keys = (e: ReactKeyboardEvent) => e.stopPropagation();

  const menuRef = useRef<() => MenuItem[]>(() => []);
  menuRef.current = () => [
    {
      label: 'Copy',
      icon: 'copy',
      disabled: !emRef.current?.hasSelection(),
      run: () => {
        const s = emRef.current?.selection();
        if (s) void navigator.clipboard?.writeText(s);
      },
    },
    ...(stream.observe
      ? []
      : [
          {
            label: 'Paste',
            icon: 'clipboard',
            run: () => void navigator.clipboard?.readText().then((t) => t && emRef.current?.paste(t)),
          },
        ]),
    { label: 'Select all', run: () => emRef.current?.selectAll() },
    { label: 'Find', icon: 'search', run: () => setSearching(true) },
    { label: 'Clear', run: () => emRef.current?.clear() },
  ];

  const attachScreen = useCallback((el: HTMLDivElement | null) => {
    screenRef.current = el;
    if (el) itemMenu(() => menuRef.current(), { label: () => propsRef.current.label })(el);
  }, []);

  const find = (back = false, q = query) => {
    if (q) back ? emRef.current?.findPrevious(q) : emRef.current?.findNext(q);
  };

  const onSearchValue = (v: string) => {
    setQuery(v);
    find(false, v);
  };

  return (
    <div
      ref={hostRef}
      className="sp-terminal"
      data-part="terminal"
      data-ready={ready ? '' : undefined}
      data-observe={stream.observe ? '' : undefined}
      data-closed={closed !== undefined ? '' : undefined}
      onKeyDown={keys}
      onFocus={() => stream.focus(true)}
      onBlur={(e: ReactFocusEvent<HTMLDivElement>) => {
        if (!hostRef.current?.contains(e.relatedTarget as Node | null)) stream.focus(false);
      }}
    >
      {searching && (
        <div className="sp-terminal__search" data-slot="search">
          <input
            ref={searchInputRef}
            className="sp-input"
            type="search"
            aria-label="Find in terminal"
            placeholder="Find"
            value={query}
            onChange={(e) => onSearchValue(e.currentTarget.value)}
            onInput={(e) => onSearchValue(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                find(e.shiftKey);
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setSearching(false);
                emRef.current?.clearSearch();
                emRef.current?.focus();
              }
            }}
          />
          <IconButton icon="chevron-up" size="sm" label="Previous match" onClick={() => find(true)} />
          <IconButton icon="chevron-down" size="sm" label="Next match" onClick={() => find()} />
          <IconButton
            icon="x"
            size="sm"
            label="Close find"
            onClick={() => {
              setSearching(false);
              emRef.current?.clearSearch();
              emRef.current?.focus();
            }}
          />
        </div>
      )}
      <div ref={attachScreen} className="sp-terminal__screen" data-slot="screen" role="region" aria-label={p.label} />
      {closed !== undefined && (
        <div className="sp-terminal__closed" data-slot="closed" role="status">
          {closed === 'ended' ? 'The terminal ended.' : closed}
        </div>
      )}
      {showKeys && (
        <div className="sp-terminal__keys" data-slot="keys" role="toolbar" aria-label="Terminal keys">
          {KEY_ROW.map((k) => (
            <button
              key={k.name}
              type="button"
              className="sp-terminal__key"
              aria-label={k.name}
              aria-pressed={k.mod ? (k.mod === 'ctrl' ? ctrl : alt) : undefined}
              onPointerDown={(e: ReactPointerEvent<HTMLButtonElement>) => e.preventDefault()}
              onClick={() => {
                if (k.mod === 'ctrl') {
                  updateCtrl(!ctrl);
                  return;
                }
                if (k.mod === 'alt') {
                  updateAlt(!alt);
                  return;
                }
                send(withModifiers(k.send!, ctrl, alt), false);
                updateCtrl(false);
                updateAlt(false);
                emRef.current?.focus();
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
