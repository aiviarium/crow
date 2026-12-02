// npm run dev: the Electron app on a live web client that reloads when the kit, the shell, the page or an
// integration change.
// Main-process or Go sidecar changes need a restart.
//
//   npm run dev [-- --recovery | --hub=<url> | sparrow://...]
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, statSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repo = path.dirname(here);
const webDir = path.join(here, 'build', 'web');
const require = createRequire(import.meta.url);
const children = new Set();

if (!existsSync(path.join(repo, 'node_modules', '@crow', 'kit'))) {
  console.error('The workspace is not installed: run bun install at the repository root first.');
  process.exit(1);
}
const pkgDir = (name) => path.join(repo, 'packages', name);

function run(cmd, args, cwd) {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

// The integrations' bundles: built first when missing or older than their sources, then again whenever their sources
// change (the watch below), and the new bundle reloads the window like any other change.
const integrations = readdirSync(path.join(repo, 'integrations')).filter((name) =>
  existsSync(path.join(repo, 'integrations', name, 'package.json')),
);
const newest = (dir) => {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }
  return t;
};
for (const name of integrations) {
  const dir = path.join(repo, 'integrations', name);
  const bundle = path.join(dir, 'dist', 'index.js');
  const src = path.join(dir, 'src');
  if (!existsSync(bundle) || (existsSync(src) && newest(src) > statSync(bundle).mtimeMs)) {
    console.log(`dev: building integrations/${name}`);
    run('bun', ['run', 'build'], dir);
  }
}

// Rebuilds an integration's bundle after its sources change, one build at a time, again if more changed meanwhile.
function bundler(name) {
  const dir = path.join(repo, 'integrations', name);
  let timer = null;
  let building = false;
  let again = false;
  const build = () => {
    if (building) {
      again = true;
      return;
    }
    building = true;
    const t = Date.now();
    console.log(`dev: rebuilding integrations/${name}`);
    const p = spawn('bun', ['run', 'build'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    children.add(p);
    p.on('exit', (code) => {
      children.delete(p);
      building = false;
      if (code === 0) console.log(`dev: integrations/${name} built in ${Date.now() - t} ms`);
      else console.error(`dev: building integrations/${name} failed; waiting for the next change`);
      if (again) {
        again = false;
        build();
      }
    });
  };
  return () => {
    clearTimeout(timer);
    timer = setTimeout(build, 200);
  };
}

// The kit's and shell's steps after tsc, then the page assembled into build/web.
function assemble() {
  const t = Date.now();
  try {
    run(process.execPath, ['scripts/build.mjs'], pkgDir('kit'));
    run(process.execPath, ['scripts/build.mjs'], pkgDir('shell'));
    run(process.execPath, [path.join(pkgDir('web'), 'build.mjs'), '--out', webDir], repo);
    console.log(`dev: web client ready in ${Date.now() - t} ms`);
  } catch {
    console.error('dev: assembling the web client failed; waiting for the next change');
  }
}

let timer = null;
let started = false;
function schedule() {
  if (!started) return;
  clearTimeout(timer);
  timer = setTimeout(assemble, 150);
}

// tsc --watch for a package; resolves after its first pass, then schedules an assemble after every later one.
function tscWatch(pkg) {
  return new Promise((resolve) => {
    const tsc = require.resolve('typescript/bin/tsc', { paths: [pkgDir(pkg)] });
    const p = spawn(process.execPath, [tsc, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], {
      cwd: pkgDir(pkg),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.add(p);
    let first = true;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (chunk) => {
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue;
        if (/error TS/.test(line) || /Found [1-9]\d* error/.test(line)) console.log(`[${pkg}] ${line}`);
        if (/Watching for file changes/.test(line)) {
          if (first) { first = false; resolve(); } else schedule();
        }
      }
    });
  });
}

// Stylesheets, brand marks, the playground page, the page itself and the integrations' builds are copied, not
// compiled.
for (const dir of [path.join(pkgDir('kit'), 'src'), path.join(pkgDir('shell'), 'src'), path.join(pkgDir('web'), 'page')]) {
  watch(dir, { recursive: true }, (_e, f) => {
    if (f && !/\.tsx?$/.test(f)) schedule();
  });
}
for (const name of integrations) {
  const dist = path.join(repo, 'integrations', name, 'dist');
  if (existsSync(dist)) watch(dist, () => schedule());
  const src = path.join(repo, 'integrations', name, 'src');
  if (existsSync(src)) watch(src, { recursive: true }, bundler(name));
}

function stopAll() {
  for (const c of children) c.kill();
}
process.on('SIGINT', () => { stopAll(); process.exit(130); });
process.on('SIGTERM', () => { stopAll(); process.exit(143); });

console.log('dev: compiling packages/kit and packages/shell (watch mode)');
// In order: the shell's types come from the kit's build.
await tscWatch('kit');
await tscWatch('shell');
assemble();
started = true;

run('npm', ['run', 'build:main'], here);
run(process.execPath, [path.join(here, 'scripts', 'build-sidecar.mjs')], here);

const electron = spawn(require('electron'), ['.', ...process.argv.slice(2)], {
  cwd: here,
  stdio: 'inherit',
  env: { ...process.env, CROW_ELECTRON_WEB_DIR: webDir },
});
children.add(electron);
electron.on('exit', (code) => {
  stopAll();
  process.exit(code ?? 0);
});
