// The stream behind sparrow.terminal@1: herdr core's attach semantics (first paint then output, CREDIT, RESIZE,
// FOCUS, FACTS, AUTOMATIC_INPUT, observers), as a small interface any provider implements, plus hcFrames(), which
// speaks hc's frames over a byte channel, the way Rookery's bridge relays them unchanged.

export type { TerminalProps, TerminalStream } from './types.js';
import type { TerminalStream } from './types.js';

// ---------- hc frames ----------

/** hc's frame kinds (framed protocol, generation 1). */
export const FRAME = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5, AUTOMATIC_INPUT: 6 } as const;
const HEADER = 9; // channel u32, kind u8, length u32, little endian

/** One frame: [channel u32][kind u8][length u32] then the payload. */
export function encodeFrame(channel: number, kind: number, payload: Uint8Array = new Uint8Array()): Uint8Array {
  const out = new Uint8Array(HEADER + payload.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, channel, true);
  v.setUint8(4, kind);
  v.setUint32(5, payload.length, true);
  out.set(payload, HEADER);
  return out;
}

/** Splits a byte stream into frames, across chunk boundaries. */
export function frameReader(onFrame: (channel: number, kind: number, payload: Uint8Array) => void): (chunk: Uint8Array) => void {
  let buf = new Uint8Array(0);
  return (chunk) => {
    const all = new Uint8Array(buf.length + chunk.length);
    all.set(buf);
    all.set(chunk, buf.length);
    let off = 0;
    while (all.length - off >= HEADER) {
      const v = new DataView(all.buffer, all.byteOffset + off);
      const len = v.getUint32(5, true);
      if (all.length - off < HEADER + len) break;
      onFrame(v.getUint32(0, true), v.getUint8(4), all.slice(off + HEADER, off + HEADER + len));
      off += HEADER + len;
    }
    buf = all.slice(off);
  };
}

const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const sizeBytes = (cols: number, rows: number) => { const b = new Uint8Array(4); const v = new DataView(b.buffer); v.setUint16(0, cols, true); v.setUint16(2, rows, true); return b; };

export interface ByteChannel {
  /** Sends bytes to the provider. */
  send(bytes: Uint8Array): void;
  /** Bytes from the provider; returns the unsubscribe. */
  onBytes(fn: (bytes: Uint8Array) => void): () => void;
  /** The channel ended. */
  onEnd?(fn: (reason?: string) => void): () => void;
}

/**
 * A TerminalStream over hc's frames on one byte channel (Rookery's bridge carries an attach's frames unchanged).
 * channel is the attach's channel as the provider numbers it.
 */
export function hcFrames(ch: ByteChannel, channel: number, opts: { observe?: boolean } = {}): TerminalStream {
  const data = new Set<(b: Uint8Array) => void>();
  const closes = new Set<(r?: string) => void>();
  const sizes = new Set<(c: number, r: number) => void>();
  // The first paint can come before the part subscribes (it loads its emulator first): hold it until then.
  let held: Uint8Array[] | undefined = [];
  let ended: { reason?: string } | undefined;
  const end = (reason?: string) => {
    if (ended) return;
    ended = { reason };
    for (const f of closes) f(reason);
  };
  const read = frameReader((c, kind, payload) => {
    if (c !== channel) return;
    if (kind === FRAME.DATA) {
      if (held) held.push(payload.slice());
      else for (const f of data) f(payload);
    } else if (kind === FRAME.CLOSE) end(payload.length ? new TextDecoder().decode(payload) : undefined);
    else if (kind === FRAME.RESIZE && payload.length >= 4) {
      const v = new DataView(payload.buffer, payload.byteOffset);
      for (const f of sizes) f(v.getUint16(0, true), v.getUint16(2, true));
    }
  });
  ch.onBytes(read);
  ch.onEnd?.(end);
  const sub = <T>(set: Set<T>, fn: T) => { set.add(fn); return () => void set.delete(fn); };
  return {
    observe: opts.observe,
    onData: (fn) => {
      const off = sub(data, fn);
      const h = held;
      held = undefined;
      for (const b of h ?? []) fn(b);
      return off;
    },
    onClose: (fn) => {
      const off = sub(closes, fn);
      if (ended) fn(ended.reason);
      return off;
    },
    onResize: (fn) => sub(sizes, fn),
    input: (bytes, automatic) => ch.send(encodeFrame(channel, automatic ? FRAME.AUTOMATIC_INPUT : FRAME.DATA, bytes)),
    credit: (n) => ch.send(encodeFrame(channel, FRAME.CREDIT, u32(n))),
    resize: (cols, rows) => ch.send(encodeFrame(channel, FRAME.RESIZE, sizeBytes(cols, rows))),
    focus: (on) => ch.send(encodeFrame(channel, FRAME.FOCUS, new Uint8Array([on ? 1 : 0]))),
    facts: (payload) => ch.send(encodeFrame(channel, FRAME.FACTS, payload)),
  };
}
