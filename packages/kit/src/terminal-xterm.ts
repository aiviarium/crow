/// <reference lib="dom" />
// sparrow.terminal@1's emulator: xterm.js, behind a small interface so the part doesn't depend on which one runs.
// A spike against ghostty-vt for wasm picked xterm.js: ghostty-web lacked mouse reporting, search, OSC 8 and correct
// non-ASCII input. Loaded on first use, so pages without a terminal don't pay for it.

import { Terminal, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';

export interface EmulatorOptions {
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  theme: ITheme;
  observe: boolean;
  onLink: (url: string) => void;
}

export interface Emulator {
  readonly cols: number;
  readonly rows: number;
  /** Which renderer draws: webgl, or dom on touch devices and where WebGL is missing or software-only. */
  readonly renderer: 'webgl' | 'dom';
  /** Draws bytes; done runs once they are parsed (then the part gives credit). */
  write(bytes: Uint8Array, done: () => void): void;
  /** Input: typed or pasted (user) and the emulator's own replies to queries (automatic). */
  onInput(fn: (data: string | Uint8Array, automatic: boolean) => void): void;
  onTitle(fn: (t: string) => void): void;
  /** An OSC handler: return true when handled. */
  onOsc(code: number, fn: (data: string) => boolean): void;
  /** Fits the element; returns the size when it changed. */
  fit(): { cols: number; rows: number } | undefined;
  resize(cols: number, rows: number): void;
  setTheme(theme: ITheme, fontFamily: string, fontSize: number): void;
  focus(): void;
  hasSelection(): boolean;
  selection(): string;
  selectAll(): void;
  paste(text: string): void;
  clear(): void;
  findNext(q: string): boolean;
  findPrevious(q: string): boolean;
  clearSearch(): void;
  /** Sends keys as if typed (the phone key row). */
  type(data: string): void;
  dispose(): void;
}

function softwareGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software/i.test(name);
  } catch {
    return true;
  }
}

export async function createEmulator(el: HTMLElement, o: EmulatorOptions): Promise<Emulator> {
  // The module loads asynchronously: the view may be gone by now, and xterm needs a live element and window.
  if (!el.isConnected) throw new Error('the terminal was closed before its emulator loaded');
  const term = new Terminal({
    allowProposedApi: true,
    scrollback: o.scrollback,
    fontFamily: o.fontFamily,
    fontSize: o.fontSize,
    theme: o.theme,
    disableStdin: o.observe,
    cursorBlink: false,
    macOptionIsMeta: true,
    rightClickSelectsWord: false,
    linkHandler: { activate: (_e, uri) => o.onLink(uri), allowNonHttpProtocols: false },
  });
  term.loadAddon(new UnicodeGraphemesAddon());
  term.unicode.activeVersion = '15-graphemes';
  const fit = new FitAddon();
  const search = new SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.open(el);
  let renderer: 'webgl' | 'dom' = 'dom';
  // The WebGL renderer is the fast one on a desktop GPU; on a software rasterizer the DOM renderer keeps up better,
  // and on touch devices it is the one that reliably draws (WebGL drew nothing under Chromium's phone emulation).
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (!touch && !softwareGL()) {
    try {
      const { WebglAddon } = await import('@xterm/addon-webgl');
      const gl = new WebglAddon();
      gl.onContextLoss(() => gl.dispose());
      term.loadAddon(gl);
      renderer = 'webgl';
    } catch {
      renderer = 'dom';
    }
  }

  // Replies to the program's queries are tagged where xterm makes them (CoreService's wasUserInput), so they go out
  // as AUTOMATIC_INPUT. Without that hook everything counts as typed.
  let user = true;
  const core = (term as unknown as { _core?: { coreService?: { triggerDataEvent?: (d: string, u?: boolean) => void } } })._core?.coreService;
  if (core?.triggerDataEvent) {
    const orig = core.triggerDataEvent.bind(core);
    core.triggerDataEvent = (d: string, u = false) => { user = u; orig(d, u); };
  }
  return {
    get cols() { return term.cols; },
    get rows() { return term.rows; },
    renderer,
    write: (bytes, done) => term.write(bytes, done),
    onInput: (fn) => {
      term.onData((d) => fn(d, !user));
      term.onBinary((d) => fn(Uint8Array.from(d, (c) => c.charCodeAt(0) & 0xff), !user));
    },
    onTitle: (fn) => void term.onTitleChange(fn),
    onOsc: (code, fn) => void term.parser.registerOscHandler(code, fn),
    fit: () => {
      const d = fit.proposeDimensions();
      if (!d || !Number.isFinite(d.cols) || !Number.isFinite(d.rows) || d.cols < 2 || d.rows < 1) return undefined;
      if (d.cols === term.cols && d.rows === term.rows) return undefined;
      term.resize(d.cols, d.rows);
      return { cols: d.cols, rows: d.rows };
    },
    resize: (cols, rows) => term.resize(cols, rows),
    setTheme: (theme, fontFamily, fontSize) => {
      term.options.theme = theme;
      term.options.fontFamily = fontFamily;
      term.options.fontSize = fontSize;
    },
    focus: () => term.focus(),
    hasSelection: () => term.hasSelection(),
    selection: () => term.getSelection(),
    selectAll: () => term.selectAll(),
    paste: (text) => term.paste(text),
    clear: () => term.clear(),
    findNext: (q) => search.findNext(q),
    findPrevious: (q) => search.findPrevious(q),
    clearSearch: () => search.clearDecorations(),
    type: (data) => term.input(data, true),
    dispose: () => term.dispose(),
  };
}
