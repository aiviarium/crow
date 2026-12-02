export interface UpdaterLike {
  autoDownload?: boolean;
  autoInstallOnAppQuit?: boolean;
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
}

export interface UpdatesOptions {
  app: { isPackaged: boolean };
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  enabled: boolean;
  load?: () => UpdaterLike;
  log?: Pick<Console, 'warn' | 'info'>;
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

// startUpdates checks for an update now and every six hours; a downloaded one installs when the app quits.
export function startUpdates({
  app,
  env,
  platform,
  enabled,
  load = () => require('electron-updater').autoUpdater as UpdaterLike,
  log = console,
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
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('error', (e: unknown) =>
    log.warn('update check failed:', e instanceof Error ? e.message : String(e)),
  );
  updater.on('update-downloaded', (info: { version?: string } | undefined) =>
    log.info(`update ${info?.version} downloaded; it installs when Crow quits`),
  );
  const check = () =>
    updater
      .checkForUpdates()
      .catch((e) => log.warn('update check failed:', e instanceof Error ? e.message : String(e)));
  void check();
  const timer = setInterval(check, 6 * 60 * 60 * 1000);
  timer.unref?.();
  return { updater, stop: () => clearInterval(timer) };
}
