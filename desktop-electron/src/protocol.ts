export const SCHEME = 'sparrow';
export const DESKTOP = 'crow-desktop-electron.desktop';
export const APPIMAGE_DESKTOP = 'crow-desktop-electron-appimage.desktop';

export interface ProtocolAppLike {
  isPackaged: boolean;
  isDefaultProtocolClient(scheme: string): boolean;
  setAsDefaultProtocolClient(scheme: string): boolean;
}

export interface ProtocolDeps {
  app: ProtocolAppLike;
  fs: typeof import('node:fs');
  path: typeof import('node:path');
  execFile: (
    file: string,
    args: readonly string[],
    callback: (error: Error | null) => void,
  ) => unknown;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  home: string;
}

// A desktop entry that opens links with the AppImage at file.
export function appImageEntry(file: string, icon?: string): string {
  const quoted = `"${file.replace(/(["`$\\])/g, '\\$1')}"`;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Crow',
    'Comment=Crow desktop',
    `Exec=${quoted} %U`,
    `TryExec=${file}`,
    icon ? `Icon=${icon}` : 'Icon=crow-desktop-electron',
    'Terminal=false',
    'Categories=Network;',
    `MimeType=x-scheme-handler/${SCHEME};`,
    'StartupWMClass=crow-desktop-electron',
    '',
  ].join('\n');
}

// registerProtocol claims sparrow:// for the installed app.
// Returns what it did, for logs and tests.
export function registerProtocol(deps: ProtocolDeps): string {
  const { app, fs, path, execFile, env, platform, home } = deps;
  if (!app.isPackaged) return 'development: not registered';
  if (platform !== 'linux') {
    if (app.isDefaultProtocolClient(SCHEME)) return 'already the handler';
    return app.setAsDefaultProtocolClient(SCHEME) ? 'registered' : 'could not register';
  }
  let desktop = DESKTOP;
  if (env.APPIMAGE) {
    desktop = APPIMAGE_DESKTOP;
    const dir = path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'applications');
    const file = path.join(dir, desktop);
    const want = appImageEntry(env.APPIMAGE);
    let have = '';
    try {
      have = fs.readFileSync(file, 'utf8');
    } catch {}
    if (have !== want) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, want, { mode: 0o644 });
      } catch (e) {
        return `could not write ${file}: ${e instanceof Error ? e.message : String(e)}`;
      }
      execFile('update-desktop-database', [dir], () => {});
    }
  }
  execFile('xdg-mime', ['default', desktop, `x-scheme-handler/${SCHEME}`], (err) => {
    if (err) console.warn(`sparrow:// registration with xdg-mime failed: ${err.message}`);
  });
  return `registered ${desktop}`;
}
