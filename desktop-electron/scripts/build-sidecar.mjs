// Builds the Go sidecar.
//
//   node scripts/build-sidecar.mjs            this machine, to build/sparrow-electron-sidecar (npm start, tests)
//   node scripts/build-sidecar.mjs linux x64  one target, to build/<os>-<arch>/, where package.json's
//                                             extraResources picks it up (os and arch as electron-builder names them)
//   node scripts/build-sidecar.mjs all        every packaged target
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GOOS = { linux: 'linux', mac: 'darwin', win: 'windows' };
const GOARCH = { x64: 'amd64', arm64: 'arm64' };
const TARGETS = [['linux', 'x64'], ['linux', 'arm64'], ['mac', 'x64'], ['mac', 'arm64'], ['win', 'x64']];

function build(out, env = {}) {
  execFileSync('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', out, '.'], {
    cwd: path.join(root, 'sidecar'),
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', ...env },
  });
  console.log(`built ${path.relative(root, out)}`);
}

function target(os, arch) {
  if (!GOOS[os] || !GOARCH[arch]) throw new Error(`unknown target ${os} ${arch}`);
  const exe = os === 'win' ? '.exe' : '';
  build(path.join(root, 'build', `${os}-${arch}`, `sparrow-electron-sidecar${exe}`), { GOOS: GOOS[os], GOARCH: GOARCH[arch] });
}

const [a, b] = process.argv.slice(2);
if (!a) build(path.join(root, 'build', process.platform === 'win32' ? 'sparrow-electron-sidecar.exe' : 'sparrow-electron-sidecar'));
else if (a === 'all') for (const [os, arch] of TARGETS) target(os, arch);
else target(a, b);
