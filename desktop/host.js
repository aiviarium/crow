// The page's host in the desktop app: window.sparrowHost calls the Go side's App service through the Wails
// runtime. The hub's web client serves a host.js of its own for plain browsers (packages/web/page/host.js); both
// give the page the same methods.
import { Call, Events } from '/wails/runtime.js';

const methods = [
  'AccessToken', 'AddUserLink', 'BuildConnectURI', 'CancelOIDCLogin', 'ClearRemote', 'ConsumeOIDCToken',
  'DeleteProfile', 'DiscoverAuth', 'EnsureWTBridge', 'EnterRecovery', 'HubConfig', 'LeaveRecovery',
  'ParseConnectURI', 'PendingConnectURI', 'RemovePeer', 'RenameProfile', 'ReopenOIDCLogin', 'SaveRemote',
  'SelectProfile', 'SignOut', 'StartOIDCLogin', 'TrustHubKeys', 'UpdateSettings', 'UserLinkState', 'UserLinkStates',
];

const host = { desktop: true, on: (name, fn) => Events.On(name, (ev) => fn(ev.data)) };
for (const m of methods) host[m] = (...args) => Call.ByName(`main.App.${m}`, ...args);
window.sparrowHost = host;
