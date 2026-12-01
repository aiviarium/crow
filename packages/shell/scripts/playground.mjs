// bun run playground: the UI playground on its own, with no hub. Serves the built packages the way the web client
// does (the /lib tree and import map of packages/web/lib.mjs), rebuilds the shell when one of its sources changes,
// and reloads the page after each build. Options: --port <n> (default 7944), --no-watch.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, watch } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { libTree, withImportMap } from '../../web/lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 7944;
const watching = !args.includes('--no-watch');
const dist = join(root, 'dist');
const kitDist = join(root, '..', 'kit', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

const build = () =>
  new Promise((resolve) => {
    const p = spawn('bun', ['run', 'build'], { cwd: root, stdio: 'inherit' });
    p.on('exit', (code) => resolve(code === 0));
  });

const page = () => {
  const reload = watching ? `<script>new EventSource('/__reload').onmessage = () => location.reload();</script>` : '';
  return withImportMap(readFileSync(join(dist, 'playground', 'index.html'), 'utf8')).replace('</body>', `${reload}</body>`);
};

/** A file under `base` for a URL path, or undefined for anything outside it. */
const fileIn = (base, rel) => {
  const p = normalize(join(base, decodeURIComponent(rel)));
  return p.startsWith(base + sep) && existsSync(p) && statSync(p).isFile() ? p : undefined;
};

const clients = new Set();
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  if (path === '/' || path === '/playground') {
    res.writeHead(302, { Location: '/playground/' }).end();
    return;
  }
  if (path === '/playground/' || path === '/playground/index.html') {
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' }).end(page());
    return;
  }
  if (path === '/__reload' && watching) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': hello\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  const under = (prefix, base) => (path.startsWith(prefix) ? fileIn(base, path.slice(prefix.length)) : undefined);
  const file = libTree().reduce((found, [prefix, dir]) => found ?? under(prefix, dir), undefined);
  if (!file) {
    res.writeHead(404, { 'Content-Type': TYPES['.txt'] }).end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
  createReadStream(file).pipe(res);
});

if (!existsSync(join(kitDist, 'runtime', 'importmap.json'))) {
  console.error('Build the kit first: bun run build in packages/kit.');
  process.exit(1);
}
if (!existsSync(join(dist, 'playground', 'index.html')) && !(await build())) process.exit(1);

if (watching) {
  let timer;
  let running = false;
  let again = false;
  const rebuild = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    const ok = await build();
    running = false;
    if (ok) for (const c of clients) c.write('data: reload\n\n');
    if (again) {
      again = false;
      void rebuild();
    }
  };
  watch(join(root, 'src'), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 150);
  });
}

server.listen(port, '127.0.0.1', () => console.log(`playground: http://127.0.0.1:${port}/playground/${watching ? ' (rebuilds on change)' : ''}`));
