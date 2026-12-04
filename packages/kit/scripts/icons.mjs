// The icons the kit carries, each a Lucide icon (ISC licence, lucide.dev), by its Lucide name.
// `node scripts/gen-icons.mjs` writes src/icon-data.ts from this list and the `lucide` package.

/** Lucide names, as modules pass them to sparrow.icon@1. */
export const NAMES = [
  'activity', 'archive', 'arrow-down', 'arrow-down-up', 'app-window', 'arrow-left', 'arrow-right', 'arrow-up', 'arrow-up-right',
  'at-sign', 'ban', 'bell', 'bird', 'bookmark', 'bot', 'box', 'boxes', 'cable', 'calendar', 'chart-column', 'check',
  'chevron-down', 'chevron-left', 'chevron-right', 'chevron-up', 'chevrons-up-down', 'circle', 'circle-alert',
  'circle-check', 'circle-dashed', 'circle-dot', 'circle-x', 'clipboard', 'clock', 'cloud', 'code', 'cog', 'columns-2', 'command', 'compass', 'contact',
  'container', 'copy', 'cpu', 'database', 'download', 'ellipsis', 'ellipsis-vertical', 'external-link', 'eye',
  'eye-off', 'factory', 'file', 'file-cog', 'file-text', 'filter', 'flag', 'folder', 'folder-kanban', 'folder-open', 'folder-plus',
  'git-branch', 'git-pull-request', 'globe', 'grip-vertical', 'hard-drive', 'hash', 'history', 'house', 'image',
  'inbox', 'info', 'key-round', 'keyboard', 'layers', 'layout-dashboard', 'layout-grid', 'link', 'list',
  'list-filter', 'loader', 'lock', 'lock-open', 'log-in', 'log-out', 'logs', 'mail', 'map-pin', 'maximize-2', 'maximize', 'menu',
  'mail-open', 'message-square', 'messages-square', 'mic', 'minimize-2', 'minus', 'monitor', 'move', 'monitor-smartphone', 'moon', 'network', 'package',
  'palette', 'panel-bottom', 'panel-left', 'panel-left-close', 'panel-right', 'panel-right-close',
  'panel-right-open', 'paperclip', 'pause', 'pencil', 'pin', 'pin-off', 'play', 'plug', 'plus', 'power', 'puzzle', 'refresh-cw',
  'reply', 'rocket', 'rotate-ccw', 'save', 'scan', 'scroll-text', 'search', 'send', 'server', 'settings', 'share-2', 'shield',
  'shield-check', 'signal', 'signal-high', 'signal-low', 'signal-medium', 'sliders-horizontal', 'smile-plus', 'sparkles', 'square', 'square-kanban', 'square-terminal', 'star', 'sun', 'table', 'tag', 'terminal',
  'ticket', 'trash-2', 'trending-up', 'triangle-alert', 'unplug', 'upload', 'user', 'user-plus', 'users', 'video',
  'waypoints', 'wifi', 'wifi-off', 'wrap-text', 'wrench', 'x', 'zap',
];

/** Sparrow's older names for the marks it already drew, kept so modules that use them still draw. */
export const ALIASES = {
  alert: 'circle-alert',
  apps: 'layout-grid',
  back: 'arrow-left',
  chevrons: 'chevrons-up-down',
  close: 'x',
  edit: 'pencil',
  expand: 'maximize-2',
  external: 'external-link',
  fit: 'scan',
  grid: 'layout-grid',
  grip: 'grip-vertical',
  home: 'house',
  key: 'key-round',
  logout: 'log-out',
  more: 'ellipsis',
  nodes: 'network',
  overview: 'layout-dashboard',
  refresh: 'refresh-cw',
  sidebar: 'panel-left',
  sliders: 'sliders-horizontal',
  trash: 'trash-2',
  warning: 'triangle-alert',
};
