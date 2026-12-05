import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface UpdaterLike {
  autoDownload?: boolean;
  autoInstallOnAppQuit?: boolean;
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate?(): Promise<unknown>;
}

// ReleaseChecker is the sidecar's releasesig: it rejects a SHA256SUMS.sig that no trusted key made, and answers
// a warning for a release without one.
export interface ReleaseChecker {
  checkRelease(sums: string, sig: string | null): Promise<{ signed: boolean; warning?: string }>;
}

// The release a version is published as.
const RELEASES = 'https://github.com/aiviarium/crow/releases/download';

// fetchRelease reads a file of a release, and answers null when the release has none.
async function fetchRelease(url: string): Promise<string | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

export interface UpdatesOptions {
  app: { isPackaged: boolean };
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  enabled: boolean;
  load?: () => UpdaterLike;
  log?: Pick<Console, 'warn' | 'info'>;
  // checker answers the sidecar, or null where it does not run. Without it a release is not checked, with a warning.
  checker?: () => ReleaseChecker | null;
  fetchFile?: (url: string) => Promise<string | null>;
}

export function canUpdate({
  app,
  env,
  platform,
}: Pick<UpdatesOptions, 'app' | 'env' | 'platform'>): boolean {
  if (!app.isPackaged) return false;
  if (platform === 'win32') return true;
  if (platform === 'linux') return Boolean(env.APPIMAGE);
  return false;
}

// startUpdates checks for an update now and every six hours. A new version is downloaded once its release's
// SHA256SUMS passes the signature check (a bad SHA256SUMS.sig refuses it, a missing one warns), and the
// download must be the file SHA256SUMS names. It installs when the app quits.
export function startUpdates({
  app,
  env,
  platform,
  enabled,
  load = () => require('electron-updater').autoUpdater as UpdaterLike,
  log = console,
  checker = () => null,
  fetchFile = fetchRelease,
}: UpdatesOptions): { updater: UpdaterLike; stop: () => void } | null {
  if (!enabled || !canUpdate({ app, env, platform })) return null;
  let updater: UpdaterLike;
  try {
    updater = load();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.warn('auto-update is off: electron-updater did not load:', msg);
    return null;
  }
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  const warn = (what: string, e: unknown) => log.warn(what, e instanceof Error ? e.message : String(e));
  let sums = '';
  // verifyRelease says whether a version may be downloaded.
  const verifyRelease = async (version: string): Promise<boolean> => {
    const base = `${RELEASES}/v${version}`;
    try {
      const text = await fetchFile(`${base}/SHA256SUMS`);
      if (text === null) {
        log.warn(`update ${version} has no SHA256SUMS; it is not checked`);
        return true;
      }
      const c = checker();
      if (!c) {
        log.warn(`update ${version} is not checked: the signature check is not running`);
        return true;
      }
      const res = await c.checkRelease(text, await fetchFile(`${base}/SHA256SUMS.sig`));
      if (res.warning) log.warn(`update ${version}: ${res.warning}`);
      sums = text;
      return true;
    } catch (e) {
      warn(`update ${version} refused:`, e);
      return false;
    }
  };
  updater.on('update-available', (info: { version?: string } | undefined) => {
    const version = info?.version ?? '';
    void verifyRelease(version).then(
      (ok) => ok && updater.downloadUpdate?.()?.catch((e) => warn('update download failed:', e)),
    );
  });
  updater.on('error', (e: unknown) =>
    log.warn('update check failed:', e instanceof Error ? e.message : String(e)),
  );
  updater.on('update-downloaded', async (info: { version?: string; downloadedFile?: string } | undefined) => {
    const file = info?.downloadedFile;
    const want = file && sums.split('\n').map((l) => l.trim().split(/\s+/)).find((f) => f[1]?.replace(/^\*/, '') === path.basename(file));
    if (file && want) {
      const got = createHash('sha256').update(await readFile(file)).digest('hex');
      if (got !== want[0]) {
        updater.autoInstallOnAppQuit = false;
        log.warn(`update ${info?.version} is not the file its SHA256SUMS names; it is not installed`);
        return;
      }
    }
    log.info(`update ${info?.version} downloaded; it installs when Crow quits`);
  });
  const check = () =>
    updater
      .checkForUpdates()
      .catch((e) => log.warn('update check failed:', e instanceof Error ? e.message : String(e)));
  void check();
  const timer = setInterval(check, 6 * 60 * 60 * 1000);
  timer.unref?.();
  return { updater, stop: () => clearInterval(timer) };
}
