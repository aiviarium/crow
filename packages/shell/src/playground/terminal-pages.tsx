// Playground page for sparrow.terminal@1: a terminal on a local stand-in for a program, so the page needs no host.

import { useMemo, type ReactNode } from 'react';
import { Terminal } from '@crow/kit/terminal.js';
import type { TerminalStream } from '@crow/kit/terminal-stream.js';
import type { Page } from './pages.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A tiny line editor that answers like a shell: echo, colours, a box, Unicode and a link. */
function demoStream(observe = false): TerminalStream {
  const out = new Set<(b: Uint8Array) => void>();
  let held: string[] | undefined = []; // what it wrote before the part subscribed
  let line = '';
  const write = (s: string) => { if (held) held.push(s); else queueMicrotask(() => { for (const f of out) f(enc.encode(s)); }); };
  const prompt = () => write('\x1b[38;5;149mdemo\x1b[0m:\x1b[34m~\x1b[0m$ ');
  const run = (cmd: string) => {
    if (cmd === 'colors') {
      let s = '';
      for (let i = 0; i < 16; i++) s += `\x1b[48;5;${i}m  `;
      s += '\x1b[0m\r\n';
      for (let r = 0; r < 24; r++) s += `\x1b[48;2;${r * 10};${120 + r * 5};${200 - r * 8}m `;
      write(s + '\x1b[0m\r\n');
    } else if (cmd === 'box') {
      write('┌──────────┐\r\n│ Crow     │\r\n└──────────┘\r\n');
    } else if (cmd === 'unicode') {
      write('wide: 你好 ｶﾀｶﾅ  emoji: 🐦 👩‍💻  combining: e\u0301\r\n');
    } else if (cmd === 'link') {
      write('\x1b]8;;https://github.com/aiviarium/crow\x07Crow on GitHub\x1b]8;;\x07\r\n');
    } else if (cmd) {
      write(`${cmd}: try colors, box, unicode or link\r\n`);
    }
    prompt();
  };
  write('\x1b]0;demo terminal\x07Commands: colors, box, unicode, link.\r\n');
  prompt();
  return {
    observe,
    onData: (fn) => {
      out.add(fn);
      for (const s of held ?? []) fn(enc.encode(s));
      held = undefined;
      return () => void out.delete(fn);
    },
    input: (bytes, automatic) => {
      if (automatic) return;
      for (const ch of dec.decode(bytes)) {
        if (ch === '\r') { write('\r\n'); run(line.trim()); line = ''; }
        else if (ch === '\x7f') { if (line) { line = line.slice(0, -1); write('\b \b'); } }
        else if (ch >= ' ') { line += ch; write(ch); }
      }
    },
    credit: () => {},
    resize: () => {},
    focus: () => {},
  };
}

const Frame = (p: { children: ReactNode }) => <div className="pg-terminal">{p.children}</div>;

export const TERMINAL_PAGES: Record<'sparrow.terminal@1', Page> = {
  'sparrow.terminal@1': {
    group: 'Text',
    about: 'A terminal over herdr core’s attach stream: full-screen programs, mouse, colours, links, search and a key row on phones.',
    demos: [
      {
        title: 'Shell',
        note: 'Type colors, box, unicode or link. Right-click for copy, paste and find.',
        render: () => {
          const stream = useMemo(() => demoStream(), []);
          return (
            <Frame>
              <Terminal label="Demo terminal" stream={stream} />
            </Frame>
          );
        },
      },
      {
        title: 'Observer',
        note: 'Watching only: no input goes back.',
        render: () => {
          const stream = useMemo(() => demoStream(true), []);
          return (
            <Frame>
              <Terminal label="Watched terminal" stream={stream} />
            </Frame>
          );
        },
      },
      {
        title: 'Key row',
        note: 'Shown on phones by default; forced on here.',
        render: () => {
          const stream = useMemo(() => demoStream(), []);
          return (
            <Frame>
              <Terminal label="Terminal with keys" stream={stream} keyRow />
            </Frame>
          );
        },
      },
    ],
  },
};
