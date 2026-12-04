export interface LocalHubInfo {
  baseUrl: string;
  webtransport: string;
  websocket: string;
  certHash: string;
  token: string;
  rootKeys: string[];
  principal: string;
}

export interface PeerConfig {
  id: string;
  url: string;
  pin?: string;
  credential: string;
  webBaseUrl?: string;
  webAuthHeader?: string;
}

export interface RemoteConfig {
  name?: string;
  baseUrl?: string;
  token?: string;
  auth?: string;
}

export interface SavedProfile {
  id: string;
  name: string;
  kind: string;
  baseUrl?: string;
  token?: string;
  auth?: string;
  rootKeys?: string[];
  peer?: PeerConfig;
  publisher?: string;
  pendingKeys?: string[];
  linkId?: string;
  refreshToken?: string;
  tokenExpiry?: string;
  issuer?: string;
  clientId?: string;
}

export interface DesktopConfig {
  dataDir?: string;
  modulesDir?: string;
  principal?: string;
  rootKeys?: string[];
  remote?: RemoteConfig;
  peers?: PeerConfig[];
  savedProfiles?: SavedProfile[];
  activeProfileId?: string;
  oidcBrowser?: string;
  oidcCallbackPort?: number;
  signedOut?: string[];
}

export interface ScopedKeys {
  prefix: string;
  profileId: string;
  name: string;
  keys: string[];
}

export interface BootConfig {
  local: LocalHubInfo;
  remote?: RemoteConfig;
  peers: PeerConfig[];
  rootKeys: string[];
  scopedKeys: ScopedKeys[];
  savedProfiles: SavedProfile[];
  activeProfileId?: string;
  oidcBrowser: string;
  oidcCallbackPort?: number;
  configPath: string;
  routes: string[];
  recovery?: boolean;
}

export interface AppSettings {
  oidcBrowser: string;
  oidcCallbackPort: number;
  rootKeys: string[];
}

export interface AuthDiscovery {
  modes: string[];
  /** Where the hub is when its address redirected there (a hub's name sent on to its port); absent when it is where asked. */
  url?: string;
  oidc?: {
    issuer: string;
    clientId: string;
    scopes?: string[];
  };
  modules?: {
    publisher?: string;
    keys?: string[];
  };
}

export interface OIDCTokens {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresAt: string;
  issuer?: string;
  clientId?: string;
}

export interface OIDCLoginResult {
  mode: string;
  authUrl: string;
  pending?: boolean;
  tokens?: OIDCTokens;
}

export interface TrustEvent {
  profileId: string;
  name: string;
  publisher?: string;
  keys: string[];
}

export interface UserLinkEvent {
  profileId: string;
  linkId: string;
  name: string;
  baseUrl: string;
  state: string;
  transport?: string;
  error?: string;
}

export interface ConnectTarget {
  kind: string;
  url: string;
  name?: string;
  rootKeys?: string[];
  auth?: string;
  token?: string;
}

export interface CLIFlags {
  configPath?: string;
  hubUrl?: string;
  token?: string;
  rootKey?: string;
  connectUri?: string;
  recovery?: boolean;
  noPublish?: boolean;
  shippedRoutes?: string;
}

export interface ShellCallbacks {
  openURL(u: string): void;
  emit(name: string, data: unknown): void;
  reloadApp(): void;
  showWindow(): void;
}

export interface HubSidecarInitConfig {
  dataDir?: string;
  modulesDir?: string;
  /** A folder of interface documents (*.cbor) the local hub holds, to check facets' claims against. */
  interfacesDir?: string;
  principal?: string;
  rootKeys?: string[];
  peers?: PeerConfig[];
  publish: boolean;
}

export interface HubSidecar {
  init(cfg: HubSidecarInitConfig): Promise<LocalHubInfo>;
  addUserLink(linkId: string, baseUrl: string): Promise<void>;
  removeUserLink(linkId: string): Promise<void>;
  reauthorizeUserLink(linkId: string): Promise<void>;
  removePeer(peerId: string): Promise<void>;
}
