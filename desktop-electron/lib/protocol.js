// Makes the installed app the handler of sparrow:// links. Electron is the primary desktop app, so it claims the
// scheme when it is installed; a development run (electron .) leaves the system alone.
//
// - Windows and macOS: app.setAsDefaultProtocolClient. The NSIS installer and the app bundle declare the scheme too.
// - Linux, deb and rpm: the package installs sparrow-desktop-electron.desktop with MimeType=x-scheme-handler/sparrow;
//   xdg-mime makes it the default.
// - Linux, AppImage: nothing is installed, so the app writes a desktop entry for the AppImage's path under
//   ~/.local/share/applications and makes that the default. The entry is rewritten when the AppImage moves.
'use strict';

const SCHEME = 'sparrow';
const DESKTOP = 'sparrow-desktop-electron.desktop';
const APPIMAGE_DESKTOP = 'sparrow-desktop-electron-appimage.desktop';

// A desktop entry that opens links with the AppImage at file.
function appImageEntry(file, icon) {
  const quoted = '"' + file.replace(/(["`$\\])/g, '\\$1') + '"';
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Sparrow',
    'Comment=Sparrow desktop',
    `Exec=${quoted} %U`,
    `TryExec=${file}`,
    icon ? `Icon=${icon}` : 'Icon=sparrow-desktop-electron',
    'Terminal=false',
    'Categories=Network;',
    `MimeType=x-scheme-handler/${SCHEME};`,
    'StartupWMClass=sparrow-desktop-electron',
    '',
  ].join('\n');
}

// registerProtocol claims sparrow:// for the installed app. deps: { app, fs, path, execFile, env, platform, home }.
// Returns what it did, for logs and tests.
function registerProtocol(deps) {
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
    try { have = fs.readFileSync(file, 'utf8'); } catch {}
    if (have !== want) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, want, { mode: 0o644 });
      } catch (e) {
        return `could not write ${file}: ${e.message}`;
      }
      execFile('update-desktop-database', [dir], () => {});
    }
  }
  execFile('xdg-mime', ['default', desktop, `x-scheme-handler/${SCHEME}`], (err) => {
    if (err) console.warn(`sparrow:// registration with xdg-mime failed: ${err.message}`);
  });
  return `registered ${desktop}`;
}

module.exports = { registerProtocol, appImageEntry, SCHEME, DESKTOP, APPIMAGE_DESKTOP };
