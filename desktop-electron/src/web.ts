import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

export const ELECTRON_HOST_JS = `// The page's host in the Electron window: window.sparrowHost calls the bindings through the preload's
// bridge (Electron IPC to the main process).
const bridge = window.sparrowElectron;
if (!bridge) throw new Error('Crow: the Electron bridge is missing (preload did not run)');

const host = { desktop: true, shell: 'electron', on: (name, fn) => bridge.on(name, fn) };
for (const m of bridge.methods) {
  host[m] = async (...args) => {
    // Rejections are rebuilt here, so the page sees the error text as is (Electron would prefix it).
    const r = await bridge.call(m, args);
    if (r && typeof r.error === 'string') throw new Error(r.error);
    return r ? r.result : undefined;
  };
}
window.sparrowHost = host;
`;

const INLINE_SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// inlineScriptHashes returns a CSP source ('sha256-…') for each inline <script> of the pages, import maps included.
export function inlineScriptHashes(
  webDir: string,
  pages: string[] = ['index.html', 'playground/index.html'],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    let content: string;
    try {
      content = fs.readFileSync(path.join(webDir, p), 'utf8');
    } catch {
      continue;
    }
    INLINE_SCRIPT_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INLINE_SCRIPT_RE.exec(content)) !== null) {
      if (m[1].includes('src=')) continue;
      const digest = crypto.createHash('sha256').update(m[2], 'utf8').digest('base64');
      const src = `'sha256-${digest}'`;
      if (!seen.has(src)) {
        seen.add(src);
        out.push(src);
      }
    }
  }
  return out;
}

// contentSecurityPolicy is the window's policy.
export function contentSecurityPolicy(hashes: string[]): string {
  const script = ["'self'", 'blob:', "'wasm-unsafe-eval'", ...hashes];
  return [
    "default-src 'none'",
    `script-src ${script.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http://127.0.0.1:*",
    "font-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* https: wss:",
    "worker-src 'self' blob:",
    "frame-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export interface WebServerOptions {
  webDir: string;
  port?: number;
  live?: boolean;
}

export interface WebServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

function listenLoopback(srv: http.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onErr = (err: Error) => reject(err);
    srv.once('error', onErr);
    srv.listen(port, '127.0.0.1', () => {
      srv.removeListener('error', onErr);
      resolve((srv.address() as AddressInfo).port);
    });
  });
}

// startWebServer serves the web client on 127.0.0.1 with the Electron host.js and CSP.
export async function startWebServer(opts: WebServerOptions): Promise<WebServer> {
  const root = path.resolve(opts.webDir);
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`web client index.html not found in ${root}`);
  }
  const live = Boolean(opts.live);
  const pages = ['index.html', 'playground/index.html'];
  const staticCSP = contentSecurityPolicy(inlineScriptHashes(root, pages));

  const srv = http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('method not allowed\n');
      return;
    }

    const policy = live ? contentSecurityPolicy(inlineScriptHashes(root, pages)) : staticCSP;
    res.setHeader('Content-Security-Policy', policy);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-cache');

    let reqPath: string;
    try {
      reqPath = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400);
      res.end('bad request');
      return;
    }

    if (reqPath === '/host.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(ELECTRON_HOST_JS);
      }
      return;
    }

    const rel = reqPath.replace(/^\/+/, '');
    let target = path.resolve(root, rel);
    if (target !== root && !target.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }

    let st: fs.Stats;
    try {
      st = fs.statSync(target);
      if (st.isDirectory()) {
        target = path.join(target, 'index.html');
        st = fs.statSync(target);
      }
    } catch {
      res.writeHead(404);
      res.end('not found');
      return;
    }

    if (!st.isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }

    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': st.size,
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    // The file can go between the stat and the read (dev mode rebuilds the page in place): the response ends short
    // rather than the stream's error taking the main process down.
    fs.createReadStream(target)
      .on('error', () => res.destroy())
      .pipe(res);
  });

  let actualPort: number;
  const preferred = opts.port && opts.port > 1024 ? opts.port : 0;
  try {
    actualPort = await listenLoopback(srv, preferred);
  } catch {
    if (preferred === 0) throw new Error('failed to bind loopback web server');
    actualPort = await listenLoopback(srv, 0);
  }

  return {
    url: `http://127.0.0.1:${actualPort}/`,
    port: actualPort,
    close: () =>
      new Promise<void>((resolve) => {
        srv.close(() => resolve());
        srv.closeAllConnections?.();
      }),
  };
}
