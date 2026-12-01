// Auto-update through electron-updater, from the GitHub releases of helightdev/crow (build.publish in
// package.json; the release workflow uploads latest*.yml next to the installers).
//
// Which builds update themselves:
// - Windows (NSIS) and Linux AppImage: yes.
// - Linux deb and rpm: no; the system's package manager updates them.
// - macOS: not yet. Squirrel.Mac only installs signed updates, and builds are unsigned until the release secrets
//   exist (TODO: sign and notarize in release.yml, then return true for darwin here).
// - A development run: never.
'use strict';

function canUpdate({ app, env, platform }) {
  if (!app.isPackaged) return false;
  if (platform === 'win32') return true;
  if (platform === 'linux') return Boolean(env.APPIMAGE);
  return false;
}

// startUpdates checks for an update now and every six hours; a downloaded one installs when the app quits.
// enabled is the autoUpdate setting.
function startUpdates({ app, env, platform, enabled, load = () => require('electron-updater').autoUpdater, log = console }) {
  if (!enabled || !canUpdate({ app, env, platform })) return null;
  let updater;
  try {
    updater = load();
  } catch (e) {
    log.warn('auto-update is off: electron-updater did not load:', e?.message || e);
    return null;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('error', (e) => log.warn('update check failed:', e?.message || e));
  updater.on('update-downloaded', (info) => log.info(`update ${info?.version} downloaded; it installs when Sparrow quits`));
  const check = () => updater.checkForUpdates().catch((e) => log.warn('update check failed:', e?.message || e));
  check();
  const timer = setInterval(check, 6 * 60 * 60 * 1000);
  timer.unref?.();
  return { updater, stop: () => clearInterval(timer) };
}

module.exports = { canUpdate, startUpdates };
