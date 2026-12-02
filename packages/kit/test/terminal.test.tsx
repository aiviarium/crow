// @vitest-environment happy-dom
// sparrow.terminal@1: hc's frames, the stream, and the part over a stand-in emulator.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { FRAME, encodeFrame, frameReader, hcFrames, type ByteChannel, type TerminalStream } from '../src/terminal-stream.js';
import { KEY_ROW, Terminal, osc52Text, osc7Path, setEmulatorLoader, withModifiers } from '../src/terminal.js';
import type { Emulator } from '../src/terminal-xterm.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
const flush = () => act(async () => { await Promise.resolve(); });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('hc frames', () => {
  it('encodes the header little endian and reads frames split across chunks', () => {
    const f = encodeFrame(7, FRAME.DATA, enc.encode('hi'));
    expect([...f.slice(0, 9)]).toEqual([7, 0, 0, 0, 0, 2, 0, 0, 0]);
    const got: [number, number, string][] = [];
    const read = frameReader((c, k, p) => got.push([c, k, dec.decode(p)]));
    const both = new Uint8Array([...f, ...encodeFrame(7, FRAME.CLOSE, enc.encode('bye'))]);
    read(both.slice(0, 4));
    read(both.slice(4, 13));
    read(both.slice(13));
    expect(got).toEqual([[7, FRAME.DATA, 'hi'], [7, FRAME.CLOSE, 'bye']]);
  });

  it('turns the stream calls into frames on the attach channel, and frames into events', () => {
    const sent: Uint8Array[] = [];
    let push: (b: Uint8Array) => void = () => {};
    const ch: ByteChannel = { send: (b) => sent.push(b), onBytes: (fn) => { push = fn; return () => {}; } };
    const s = hcFrames(ch, 3);
    const frames = () => { const out: [number, number, number[]][] = []; const r = frameReader((c, k, p) => out.push([c, k, [...p]])); sent.forEach(r); return out; };
    s.input(enc.encode('a'), false);
    s.input(enc.encode('\x1b[1;1R'), true);
    s.credit(300);
    s.resize(100, 30);
    s.focus(true);
    expect(frames()).toEqual([
      [3, FRAME.DATA, [97]],
      [3, FRAME.AUTOMATIC_INPUT, [...enc.encode('\x1b[1;1R')]],
      [3, FRAME.CREDIT, [44, 1, 0, 0]],
      [3, FRAME.RESIZE, [100, 0, 30, 0]],
      [3, FRAME.FOCUS, [1]],
    ]);
    const data: string[] = [];
    const sizes: number[][] = [];
    let closed: string | undefined;
    s.onData((b) => data.push(dec.decode(b)));
    s.onResize!((c, r) => sizes.push([c, r]));
    s.onClose!((r) => { closed = r ?? 'none'; });
    push(encodeFrame(9, FRAME.DATA, enc.encode('other channel')));
    push(encodeFrame(3, FRAME.DATA, enc.encode('paint')));
    push(encodeFrame(3, FRAME.RESIZE, new Uint8Array([80, 0, 24, 0])));
    push(encodeFrame(3, FRAME.CLOSE));
    expect(data).toEqual(['paint']);
    expect(sizes).toEqual([[80, 24]]);
    expect(closed).toBe('none');
  });

  it('holds the first paint and an early end until the part subscribes', () => {
    let push: (b: Uint8Array) => void = () => {};
    const s = hcFrames({ send: () => {}, onBytes: (fn) => { push = fn; return () => {}; } }, 1);
    push(encodeFrame(1, FRAME.DATA, enc.encode('first paint')));
    push(encodeFrame(1, FRAME.CLOSE, enc.encode('exited')));
    const data: string[] = [];
    let closed: string | undefined;
    s.onData((b) => data.push(dec.decode(b)));
    s.onClose!((r) => { closed = r; });
    expect(data).toEqual(['first paint']);
    expect(closed).toBe('exited');
  });
});

describe('terminal helpers', () => {
  it('applies sticky Ctrl and Alt', () => {
    expect(withModifiers('c', true, false)).toBe('\x03');
    expect(withModifiers('x', false, true)).toBe('\x1bx');
    expect(withModifiers('\x1b[A', true, false)).toBe('\x1b[A');
  });
  it('reads OSC 52 and OSC 7', () => {
    expect(osc52Text('c;' + btoa('héllo'.normalize('NFC').replace(/[^\x00-\x7f]/g, (c) => String.fromCharCode(...enc.encode(c)))))).toBe('héllo');
    expect(osc52Text('c;?')).toBeUndefined();
    expect(osc7Path('file://host/home/me/my%20dir')).toBe('/home/me/my dir');
    expect(osc7Path('http://x/y')).toBeUndefined();
  });
});

function fakeEmulator() {
  const em = {
    written: [] as string[],
    input: undefined as undefined | ((d: string | Uint8Array, automatic: boolean) => void),
    osc: new Map<number, (d: string) => boolean>(),
    title: undefined as undefined | ((t: string) => void),
    disposed: false,
  };
  const api: Emulator = {
    cols: 80,
    rows: 24,
    renderer: 'dom',
    write: (b, done) => { em.written.push(dec.decode(b)); done(); },
    onInput: (fn) => { em.input = fn; },
    onTitle: (fn) => { em.title = fn; },
    onOsc: (c, fn) => void em.osc.set(c, fn),
    fit: () => ({ cols: 100, rows: 30 }),
    resize: () => {},
    setTheme: () => {},
    focus: () => {},
    hasSelection: () => false,
    selection: () => '',
    selectAll: () => {},
    paste: () => {},
    clear: () => {},
    findNext: () => true,
    findPrevious: () => true,
    clearSearch: () => {},
    type: () => {},
    dispose: () => { em.disposed = true; },
  };
  return { em, api };
}

function fakeStream(observe = false) {
  const data = new Set<(b: Uint8Array) => void>();
  const close = new Set<(r?: string) => void>();
  const s = {
    observe,
    inputs: [] as [string, boolean][],
    credits: [] as number[],
    sizes: [] as number[][],
    focus: [] as boolean[],
    emit: (t: string) => { for (const f of data) f(enc.encode(t)); },
    end: (r?: string) => { for (const f of close) f(r); },
  };
  const stream: TerminalStream = {
    observe,
    onData: (fn) => { data.add(fn); return () => void data.delete(fn); },
    onClose: (fn) => { close.add(fn); return () => void close.delete(fn); },
    input: (b, a) => s.inputs.push([dec.decode(b), a]),
    credit: (n) => s.credits.push(n),
    resize: (c, r) => s.sizes.push([c, r]),
    focus: (f) => s.focus.push(f),
  };
  return { s, stream };
}

describe('sparrow.terminal@1', () => {
  const disposers: (() => void)[] = [];
  afterEach(() => { disposers.splice(0).forEach((d) => d()); document.body.innerHTML = ''; });
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };

  const mount = (stream: TerminalStream, extra: Record<string, unknown> = {}) => {
    const { em, api } = fakeEmulator();
    setEmulatorLoader(async () => api);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const title = vi.fn();
    const r = createRoot(host);
    act(() => {
      r.render(<Terminal label="Shell" stream={stream} onTitle={title} {...extra} />);
    });
    disposers.push(() => {
      act(() => {
        r.unmount();
      });
    });
    return { em, host, title };
  };

  it('draws the stream, gives credit for what it drew, fits and sends typing and replies apart', async () => {
    const { s, stream } = fakeStream();
    const { em, host, title } = mount(stream);
    await vi.waitFor(async () => { await flush(); expect(host.querySelector('[data-part="terminal"][data-ready]')).not.toBeNull(); });
    expect(s.sizes).toEqual([[100, 30]]);
    s.emit('hello');
    expect(em.written).toEqual(['hello']);
    expect(s.credits).toEqual([5]);
    em.input!('ls\r', false);
    em.input!('\x1b[24;80R', true);
    expect(s.inputs).toEqual([['ls\r', false], ['\x1b[24;80R', true]]);
    em.title!('vim');
    expect(title).toHaveBeenCalledWith('vim');
    expect(host.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe('Shell');
    act(() => { s.end('core restarted'); });
    await flush();
    expect(host.querySelector('[data-slot="closed"]')?.textContent).toBe('core restarted');
  });

  it('keeps keys from the shell and sends the key row with sticky modifiers', async () => {
    const { s, stream } = fakeStream();
    const { host } = mount(stream, { keyRow: true });
    await vi.waitFor(async () => { await flush(); expect(host.querySelector('[data-ready]')).not.toBeNull(); });
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    act(() => {
      host.querySelector('[data-slot="screen"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
    const key = (name: string) => host.querySelector<HTMLButtonElement>(`[data-slot="keys"] [aria-label="${name}"]`)!;
    expect(host.querySelectorAll('[data-slot="keys"] button')).toHaveLength(KEY_ROW.length);
    act(() => {
      key('Escape').click();
      key('Control').click();
    });
    await flush();
    expect(key('Control').getAttribute('aria-pressed')).toBe('true');
    act(() => {
      key('Up').click();
    });
    expect(s.inputs).toEqual([['\x1b', false], ['\x1b[A', false]]);
  });

  it('sends nothing while observing, and asks before a program sets the clipboard', async () => {
    const { s, stream } = fakeStream(true);
    const confirm = vi.fn(async () => false);
    const { em, host } = mount(stream, { confirmClipboard: confirm, keyRow: true });
    await vi.waitFor(async () => { await flush(); expect(host.querySelector('[data-ready]')).not.toBeNull(); });
    em.input!('x', false);
    expect(s.inputs).toEqual([]);
    expect(s.sizes).toEqual([]);
    expect(host.querySelector('[data-slot="keys"]')).toBeNull();
    expect(em.osc.get(52)!('c;' + btoa('secret'))).toBe(true);
    await settle();
    expect(confirm).toHaveBeenCalledWith('secret');
  });
});
