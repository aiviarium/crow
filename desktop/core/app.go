package core

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/helightdev/crow/desktop/forward"
	"github.com/helightdev/crow/desktop/localhub"
	"github.com/aiviarium/sparrow/go/cbor"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/web"
)

// CLIFlags holds optional command-line overrides for launching sparrow-desktop.
type CLIFlags struct {
	ConfigPath string
	HubURL     string
	Token      string
	RootKey    string
	ConnectURI string
	// Recovery starts on the embedded hub with the stock UI and no shell modules.
	Recovery bool
	// DefaultConfigDir is the directory under the user's config directory used when neither ConfigPath nor
	// SPARROW_DESKTOP_CONFIG is set ("sparrow-desktop" when empty).
	DefaultConfigDir string
	// NoPublish keeps the embedded hub out of client.LocalHubPath, so a second shell running next to the main app
	// does not take over (and on exit remove) the description local programs use to find the main app's hub.
	NoPublish bool
	// PublishAs names this app in that description: "electron" (the primary app) or "wails" (the slim one).
	PublishAs string
	// PublishYield publishes only while no other live app does, and takes over once it is gone, so local programs
	// find the primary app's hub when both run. The Wails app yields to Electron.
	PublishYield bool
}

// Shell is what the App needs from the window it runs behind: the Wails app, or the Electron sidecar.
type Shell interface {
	// OpenURL opens u in the system browser.
	OpenURL(u string) error
	// Emit sends an event to the page (window.sparrowHost.on).
	Emit(name string, data any)
	// ReloadApp loads the app's page again, also when the window shows an identity provider's page.
	ReloadApp()
	// ShowWindow restores and focuses the window.
	ShowWindow()
}

// ShippedRoutes lists how this build may reach a remote hub: "direct" (the window talks to the hub) and "local"
// (this computer's hub links to it and the window talks to the local hub). The shells set it from their own
// main.shippedRoutes, which a distribution narrows with -ldflags "-X main.shippedRoutes=direct".
var ShippedRoutes = "direct,local"

func routes() []string {
	var out []string
	for _, r := range strings.Split(ShippedRoutes, ",") {
		if r = strings.TrimSpace(r); r == "direct" || r == "local" {
			out = append(out, r)
		}
	}
	if len(out) == 0 {
		out = []string{"direct"}
	}
	return out
}

// RemoteConfig configures a direct connection from the desktop hull to a remote
// Sparrow hub (standard client mode, no peer-hub registration required).
type RemoteConfig struct {
	Name    string `json:"name,omitempty"`
	BaseURL string `json:"baseUrl,omitempty"`
	Token   string `json:"token,omitempty"`
	Auth    string `json:"auth,omitempty"` // "oidc" or "bearer"
}

// SavedProfile stores a reusable hub connection profile (Direct or Peer).
type SavedProfile struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Kind    string `json:"kind"` // "direct" or "peer"
	BaseURL string `json:"baseUrl,omitempty"`
	Token   string `json:"token,omitempty"`
	Auth    string `json:"auth,omitempty"`
	// RootKeys are the module keys trusted for this hub's modules only (see trust.go), after the person confirmed
	// them when linking, from the hub's advertised publisher or a connect link's rk.
	RootKeys []string             `json:"rootKeys,omitempty"`
	Peer     *localhub.PeerConfig `json:"peer,omitempty"`
	// Publisher is the name the hub gave for who signs its modules.
	Publisher string `json:"publisher,omitempty"`
	// PendingKeys are keys the hub advertises now that differ from the trusted ones. The old trust is dropped and
	// the window asks the person about these.
	PendingKeys []string `json:"pendingKeys,omitempty"`
	// A "user-link" profile reaches the hub through this computer's hub as the signed-in user (see
	// localhub.UserLink). LinkID is its local name; the remote facets appear as "<LinkID>/<facet>".
	LinkID string `json:"linkId,omitempty"`
	// RefreshToken, TokenExpiry, Issuer and ClientID keep a user link's OIDC sign-in fresh. They are never sent
	// to the window.
	RefreshToken string    `json:"refreshToken,omitempty"`
	TokenExpiry  time.Time `json:"tokenExpiry,omitempty"`
	Issuer       string    `json:"issuer,omitempty"`
	ClientID     string    `json:"clientId,omitempty"`
}

// DesktopConfig is persisted at SPARROW_DESKTOP_CONFIG or
// ~/.config/sparrow-desktop/config.json.
type DesktopConfig struct {
	DataDir          string                `json:"dataDir,omitempty"`
	ModulesDir       string                `json:"modulesDir,omitempty"`
	Principal        string                `json:"principal,omitempty"`
	RootKeys         []string              `json:"rootKeys,omitempty"`
	Remote           *RemoteConfig         `json:"remote,omitempty"`
	Peers            []localhub.PeerConfig `json:"peers,omitempty"`
	SavedProfiles    []SavedProfile        `json:"savedProfiles,omitempty"`
	ActiveProfileID  string                `json:"activeProfileId,omitempty"`
	OIDCBrowser      string                `json:"oidcBrowser,omitempty"`      // "system" (default) or "local"
	OIDCCallbackPort int                   `json:"oidcCallbackPort,omitempty"` // 0 = ephemeral
	// SignedOut lists hubs the user signed out of or forgot. Their next sign-in asks the identity provider to show
	// its login page again (prompt=login) instead of reusing the provider's own session.
	SignedOut []string `json:"signedOut,omitempty"`
}

// BootConfig is returned to the page via App.HubConfig().
type BootConfig struct {
	Local    localhub.ClientInfo   `json:"local"`
	Remote   *RemoteConfig         `json:"remote,omitempty"`
	Peers    []localhub.PeerConfig `json:"peers"`
	RootKeys []string              `json:"rootKeys"`
	// ScopedKeys are module keys trusted only for the modules of one hub, see trust.go.
	ScopedKeys       []ScopedKeys   `json:"scopedKeys"`
	SavedProfiles    []SavedProfile `json:"savedProfiles"`
	ActiveProfileID  string         `json:"activeProfileId,omitempty"`
	OIDCBrowser      string         `json:"oidcBrowser"`
	OIDCCallbackPort int            `json:"oidcCallbackPort,omitempty"`
	WTBridgeURL      string         `json:"wtBridgeUrl,omitempty"`
	ConfigPath       string         `json:"configPath"`
	// Routes is how this build may reach a remote hub, see ShippedRoutes.
	Routes []string `json:"routes"`
	// Recovery is set while the app runs the stock UI on the embedded hub.
	Recovery bool `json:"recovery,omitempty"`
}

// OIDCLoginResult is returned by App.StartOIDCLogin to the WebView.
type OIDCLoginResult struct {
	Mode    string      `json:"mode"`
	AuthURL string      `json:"authUrl"`
	Pending bool        `json:"pending,omitempty"`
	Tokens  *OIDCTokens `json:"tokens,omitempty"`
}

// App is the desktop app's Go side. Its exported methods are the bindings the page calls through
// window.sparrowHost; the shell (Wails or the Electron sidecar) carries the calls and the events. Lifecycle and
// shell hooks are on Lifecycle, so they are not bindings.
type App struct {
	ctx           context.Context
	shell         Shell
	flags         CLIFlags
	mu            sync.Mutex
	cfg           DesktopConfig
	configPath    string
	hub           *localhub.Instance
	wtBridge      *localhub.WTBridge
	oidcSess      *OIDCAuthSession
	completedOIDC map[string]*OIDCTokens
	// lastOIDC keeps the last sign-in per hub (with its refresh token) for AddUserLink; completedOIDC is consumed
	// by the in-window flow.
	lastOIDC map[string]*OIDCTokens
	// pendingConnectURI is a sparrow:// link the app was opened with, until the UI takes it.
	pendingConnectURI string
	recovery          bool
	log               *slog.Logger
}

func NewApp(flags CLIFlags) *App {
	return &App{flags: flags, completedOIDC: map[string]*OIDCTokens{}, lastOIDC: map[string]*OIDCTokens{}, recovery: flags.Recovery, log: slog.Default()}
}

// Lifecycle drives an App from its shell. It is a separate type so that its methods are not bound to the page.
type Lifecycle struct{ a *App }

// Control returns the App's lifecycle hooks.
func Control(a *App) Lifecycle { return Lifecycle{a} }

// SetShell connects the App to its window. Call it before Startup.
func (l Lifecycle) SetShell(s Shell) { l.a.shell = s }

// Startup starts the embedded hub.
func (l Lifecycle) Startup(ctx context.Context) { l.a.startup(ctx) }

// Shutdown stops the embedded hub and anything else the app started.
func (l Lifecycle) Shutdown() { l.a.shutdown() }

// OpenLink takes a sparrow:// link the OS handed the running app.
func (l Lifecycle) OpenLink(uri string) { l.a.openLink(uri) }

// EnterRecovery reloads the window into recovery: the embedded hub with the stock UI and no shell modules. The
// saved hubs are left as they are. It is Go state, so it survives the reload of a page a broken shell left behind.
func (a *App) EnterRecovery() {
	a.setRecovery(true)
}

// LeaveRecovery reloads the window back into the normal start.
func (a *App) LeaveRecovery() {
	a.setRecovery(false)
}

// EscapeHotkey runs for Ctrl+Alt+Shift+R caught outside the page. While the window shows an identity provider's page
// for an in-window sign-in, it cancels that sign-in and brings the app back; otherwise it enters recovery.
func (a *App) EscapeHotkey() {
	a.mu.Lock()
	sess := a.oidcSess
	inWindow := sess != nil && sess.Mode == "local"
	a.mu.Unlock()
	if !inWindow {
		a.EnterRecovery()
		return
	}
	a.CancelOIDCLogin()
	a.reloadApp()
}

func (a *App) setRecovery(on bool) {
	a.mu.Lock()
	a.recovery = on
	a.mu.Unlock()
	a.reloadApp()
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	cfgPath := a.resolveConfigPath()
	cfg := loadDesktopConfig(cfgPath)

	// A sparrow:// link from the command line or the OS is not applied here: the UI shows the person which hub it is
	// and lets them sign in or link it. See PendingConnectURI.
	if a.flags.ConnectURI != "" {
		if _, err := ParseConnectURI(a.flags.ConnectURI); err != nil {
			a.log.Warn("ignoring invalid sparrow:// link", "uri", a.flags.ConnectURI, "err", err)
		} else {
			a.pendingConnectURI = a.flags.ConnectURI
		}
	}

	// Apply explicit CLI flag overrides (ephemeral for this launch unless saved from UI).
	if a.flags.RootKey != "" {
		cfg.RootKeys = appendUnique(cfg.RootKeys, strings.ToLower(strings.TrimSpace(a.flags.RootKey)))
	}
	if a.flags.HubURL != "" {
		cfg.Remote = &RemoteConfig{
			BaseURL: strings.TrimRight(strings.TrimSpace(a.flags.HubURL), "/"),
			Token:   strings.TrimSpace(a.flags.Token),
		}
	}

	inst, err := localhub.Start(ctx, localhub.Config{
		DataDir:      cfg.DataDir,
		ModulesDir:   cfg.ModulesDir,
		Principal:    cfg.Principal,
		RootKeys:     cfg.RootKeys,
		Peers:        cfg.Peers,
		Logger:       a.log,
		Publish:      !a.flags.NoPublish,
		PublishAs:    a.flags.PublishAs,
		PublishYield: a.flags.PublishYield,
	})
	if err != nil {
		a.log.Error("failed to start embedded local hub", "err", err)
		return
	}

	a.mu.Lock()
	a.cfg = cfg
	a.configPath = cfgPath
	a.hub = inst
	a.mu.Unlock()

	if err := a.attachBuiltInDesktopNode(ctx, inst); err != nil {
		a.log.Warn("failed to attach built-in desktop node", "err", err)
	}
	a.startSavedUserLinks()
	go a.checkPublishers(ctx)
	a.log.Info("sparrow desktop local hub ready",
		"web", inst.Info.BaseURL,
		"webtransport", inst.Info.WebTransport,
		"websocket", inst.Info.WebSocket,
	)
}

func (a *App) shutdown() {
	a.mu.Lock()
	h := a.hub
	b := a.wtBridge
	o := a.oidcSess
	a.wtBridge = nil
	a.oidcSess = nil
	a.mu.Unlock()
	if o != nil {
		o.Cancel()
	}
	if b != nil {
		_ = b.Close()
	}
	if h != nil {
		h.Close()
	}
}

// HubConfig returns the embedded local hub info plus any configured remote hub
// target, saved profiles, OIDC settings, and trusted root keys.
func (a *App) HubConfig() BootConfig {
	a.mu.Lock()
	defer a.mu.Unlock()
	var local localhub.ClientInfo
	if a.hub != nil {
		local = a.hub.Info
	}
	var remote *RemoteConfig
	if a.cfg.Remote != nil && a.cfg.Remote.BaseURL != "" {
		cp := *a.cfg.Remote
		remote = &cp
	}
	browserMode := a.cfg.OIDCBrowser
	if browserMode == "" {
		browserMode = "system"
	}
	bridgeURL := ""
	if a.wtBridge != nil {
		bridgeURL = a.wtBridge.BaseURL()
	}
	peers := append([]localhub.PeerConfig(nil), a.cfg.Peers...)
	if peers == nil {
		peers = []localhub.PeerConfig{}
	}
	profiles := append([]SavedProfile(nil), a.cfg.SavedProfiles...)
	if profiles == nil {
		profiles = []SavedProfile{}
	}
	for i := range profiles {
		profiles[i].RefreshToken = ""
	}
	rootKeys := append([]string(nil), a.cfg.RootKeys...)
	if rootKeys == nil {
		rootKeys = []string{}
	}
	return BootConfig{
		Local:            local,
		Remote:           remote,
		Peers:            peers,
		RootKeys:         rootKeys,
		ScopedKeys:       a.scopedKeysLocked(),
		SavedProfiles:    profiles,
		ActiveProfileID:  a.cfg.ActiveProfileID,
		OIDCBrowser:      browserMode,
		OIDCCallbackPort: a.cfg.OIDCCallbackPort,
		WTBridgeURL:      bridgeURL,
		ConfigPath:       a.configPath,
		Routes:           routes(),
		Recovery:         a.recovery,
	}
}

// DiscoverAuth queries GET <baseURL>/sparrow/auth to inspect the hub's supported auth modes.
func (a *App) DiscoverAuth(baseURL string) (*web.AuthDiscovery, error) {
	ctx, cancel := context.WithTimeout(a.baseCtx(), 10*time.Second)
	defer cancel()
	return DiscoverHubAuth(ctx, nil, baseURL)
}

// StartOIDCLogin discovers OIDC settings on baseURL and starts an RFC 8252 PKCE (S256) login.
//
// In "system" mode (default), opens the system browser and blocks until login completes.
// In "local" mode, starts the loopback callback server and returns AuthURL immediately so
// the Wails WebView can open it; call WaitOIDCLogin() to await the resulting tokens.
// StartOIDCLogin begins an OIDC PKCE login for the hub at baseURL.
// mode may be "system" (opens system browser and waits) or "local" (returns
// authUrl for fullscreen in-app WebView redirect; redirects back to returnURL
// once complete and stores the token for ConsumeOIDCToken).
func (a *App) StartOIDCLogin(baseURL, mode, returnURL string) (*OIDCLoginResult, error) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		return nil, errors.New("hub baseUrl is required")
	}
	discCtx, discCancel := context.WithTimeout(a.baseCtx(), 10*time.Second)
	disc, err := DiscoverHubAuth(discCtx, nil, baseURL)
	discCancel()
	if err != nil {
		return nil, err
	}
	if disc.OIDC == nil || disc.OIDC.Issuer == "" || disc.OIDC.ClientID == "" {
		return nil, errors.New("hub does not advertise OIDC authentication")
	}

	a.mu.Lock()
	if mode == "" {
		mode = a.cfg.OIDCBrowser
	}
	if mode == "" {
		mode = "system"
	}
	cbPort := a.cfg.OIDCCallbackPort
	tokenPath := a.oidcTokenStorePathLocked()
	prompt := ""
	if slices.Contains(a.cfg.SignedOut, baseURL) {
		prompt = "login"
	}
	if a.oidcSess != nil {
		a.oidcSess.Cancel()
		a.oidcSess = nil
	}
	delete(a.completedOIDC, baseURL)
	a.mu.Unlock()

	var openFn func(string)
	if mode == "system" && a.shell != nil {
		openFn = a.openURL
	}

	sess, err := StartOIDCLogin(a.baseCtx(), OIDCLoginOptions{
		Issuer:         disc.OIDC.Issuer,
		ClientID:       disc.OIDC.ClientID,
		Scopes:         disc.OIDC.Scopes,
		CallbackPort:   cbPort,
		Mode:           mode,
		OpenURL:        openFn,
		LocalDoneURL:   strings.TrimSpace(returnURL),
		TokenStorePath: tokenPath,
		Prompt:         prompt,
		OnComplete: func(toks *OIDCTokens, err error) {
			if err == nil && toks != nil {
				if toks.Issuer == "" {
					toks.Issuer, toks.ClientID = disc.OIDC.Issuer, disc.OIDC.ClientID
				}
				a.mu.Lock()
				a.completedOIDC[baseURL] = toks
				a.lastOIDC[baseURL] = toks
				if i := slices.Index(a.cfg.SignedOut, baseURL); i >= 0 {
					a.cfg.SignedOut = slices.Delete(a.cfg.SignedOut, i, i+1)
					_ = saveDesktopConfig(a.configPath, a.cfg)
				}
				a.mu.Unlock()
			}
			if mode == "local" {
				go func() {
					time.Sleep(50 * time.Millisecond)
					a.reloadApp()
				}()
			}
		},
	})
	if err != nil {
		return nil, err
	}

	a.mu.Lock()
	a.oidcSess = sess
	a.cfg.OIDCBrowser = mode
	_ = saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()

	if mode == "local" {
		return &OIDCLoginResult{
			Mode:    "local",
			AuthURL: sess.AuthURL,
			Pending: true,
		}, nil
	}

	waitCtx, cancel := context.WithTimeout(a.baseCtx(), 5*time.Minute)
	defer cancel()
	toks, err := sess.Wait(waitCtx)
	if err != nil {
		return nil, signInError(err)
	}
	return &OIDCLoginResult{
		Mode:    "system",
		AuthURL: sess.AuthURL,
		Tokens:  toks,
	}, nil
}

// CancelOIDCLogin stops a sign-in that is waiting for the browser. StartOIDCLogin then fails with ErrSignInCancelled.
func (a *App) CancelOIDCLogin() {
	a.mu.Lock()
	sess := a.oidcSess
	a.oidcSess = nil
	a.mu.Unlock()
	if sess != nil {
		sess.Cancel()
	}
}

// ReopenOIDCLogin opens the sign-in page of the waiting sign-in in the system browser again, for when its tab was
// closed or lost.
func (a *App) ReopenOIDCLogin() error {
	a.mu.Lock()
	sess := a.oidcSess
	a.mu.Unlock()
	if sess == nil || sess.AuthURL == "" {
		return errors.New("no sign-in is waiting")
	}
	a.openURL(sess.AuthURL)
	return nil
}

// PendingConnectURI returns the sparrow:// link the app was opened with, once, or "" if there is none.
func (a *App) PendingConnectURI() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	uri := a.pendingConnectURI
	a.pendingConnectURI = ""
	return uri
}

// openLink takes a sparrow:// link the OS handed the running app: the UI shows which hub it is, as for a link the
// app was started with.
func (a *App) openLink(uri string) {
	if uri == "" {
		return
	}
	if _, err := ParseConnectURI(uri); err != nil {
		a.log.Warn("ignoring invalid sparrow:// link", "uri", uri, "err", err)
		return
	}
	a.mu.Lock()
	a.pendingConnectURI = uri
	a.mu.Unlock()
	a.emit("sparrow:link", uri)
	if a.shell != nil {
		a.shell.ShowWindow()
	}
}

// reloadApp loads the app's page again, also when the window shows an identity provider's page.
func (a *App) reloadApp() {
	if a.shell != nil {
		a.shell.ReloadApp()
	}
}

func (a *App) openURL(u string) {
	if a.shell != nil {
		if err := a.shell.OpenURL(u); err != nil {
			a.log.Warn("could not open the browser", "url", u, "err", err)
		}
	}
}

func (a *App) emit(name string, data any) {
	if a.shell != nil {
		a.shell.Emit(name, data)
	}
}

// ErrSignInCancelled and ErrSignInTimedOut are what StartOIDCLogin fails with when the person cancels or does not
// finish signing in. The UI tells them apart by these messages.
var (
	ErrSignInCancelled = errors.New("sign-in cancelled")
	ErrSignInTimedOut  = errors.New("sign-in timed out")
)

func signInError(err error) error {
	switch {
	case errors.Is(err, context.Canceled):
		return ErrSignInCancelled
	case errors.Is(err, context.DeadlineExceeded):
		return ErrSignInTimedOut
	}
	return err
}

// ConsumeOIDCToken returns and clears a completed in-app OIDC token for baseURL.
func (a *App) ConsumeOIDCToken(baseURL string) *OIDCTokens {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	a.mu.Lock()
	defer a.mu.Unlock()
	toks := a.completedOIDC[baseURL]
	delete(a.completedOIDC, baseURL)
	return toks
}

// WaitOIDCLogin awaits completion of an in-flight "local" mode OIDC login.
func (a *App) WaitOIDCLogin() (*OIDCTokens, error) {
	a.mu.Lock()
	sess := a.oidcSess
	a.mu.Unlock()
	if sess == nil {
		return nil, errors.New("no OIDC login in progress")
	}
	waitCtx, cancel := context.WithTimeout(a.baseCtx(), 5*time.Minute)
	defer cancel()
	return sess.Wait(waitCtx)
}

// ParseConnectURI parses and validates a sparrow://connect or sparrow://peer URI.
func (a *App) ParseConnectURI(raw string) (*ConnectTarget, error) {
	return ParseConnectURI(raw)
}

// BuildConnectURI builds a shareable sparrow://connect URI for the active hub
// (omitting raw bearer tokens for safe sharing).
func (a *App) BuildConnectURI() (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cfg.Remote != nil && a.cfg.Remote.BaseURL != "" {
		return FormatConnectURI(ConnectTarget{
			Kind:     "connect",
			URL:      a.cfg.Remote.BaseURL,
			Name:     a.cfg.Remote.Name,
			RootKeys: a.cfg.RootKeys,
			Auth:     a.cfg.Remote.Auth,
		})
	}
	if a.hub != nil && a.hub.Info.BaseURL != "" {
		return FormatConnectURI(ConnectTarget{
			Kind:     "connect",
			URL:      a.hub.Info.BaseURL,
			Name:     "Local Sparrow Hub",
			RootKeys: a.cfg.RootKeys,
		})
	}
	return "", errors.New("no active hub to share")
}

// SaveRemote persists a direct remote Sparrow hub target (name, baseUrl, bearer
// token, and the module keys the person chose to trust for this hub), records it
// in SavedProfiles, and returns the updated BootConfig so the frontend can connect
// immediately without restarting. rootKey is one hex key or several separated by
// commas; empty keeps what the hub's saved entry trusts.
func (a *App) SaveRemote(name, baseURL, token, rootKey string) (BootConfig, error) {
	name = strings.TrimSpace(name)
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	token = strings.TrimSpace(token)
	if baseURL == "" {
		return BootConfig{}, errors.New("hub baseUrl is required")
	}
	keys, err := parseKeys(rootKey)
	if err != nil {
		return BootConfig{}, err
	}
	if name == "" {
		name = defaultProfileName(baseURL)
	}

	a.mu.Lock()
	a.cfg.Remote = &RemoteConfig{Name: name, BaseURL: baseURL, Token: token}
	profID := "direct:" + baseURL
	prof := SavedProfile{
		ID:      profID,
		Name:    name,
		Kind:    "direct",
		BaseURL: baseURL,
		Token:   token,
	}
	a.keepTrustLocked(&prof, keys)
	// Keep the sign-in's refresh token, so AccessToken can renew the token before the hub ends the session.
	if toks := a.lastOIDC[baseURL]; toks != nil && toks.AccessToken == token {
		prof.RefreshToken, prof.TokenExpiry, prof.Issuer, prof.ClientID = toks.RefreshToken, toks.ExpiresAt, toks.Issuer, toks.ClientID
	}
	a.cfg.SavedProfiles = upsertProfile(a.cfg.SavedProfiles, prof)
	a.cfg.ActiveProfileID = profID
	err = saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// ClearRemote removes the active direct remote hub target and returns to the
// embedded local hub.
func (a *App) ClearRemote() (BootConfig, error) {
	a.mu.Lock()
	a.cfg.Remote = nil
	a.cfg.ActiveProfileID = ""
	if a.wtBridge != nil {
		_ = a.wtBridge.Close()
		a.wtBridge = nil
	}
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// AppSettings are the settings of this app the hub UI can change.
type AppSettings struct {
	// OIDCBrowser is where sign-in pages open: "system" or "local" (this window).
	OIDCBrowser string `json:"oidcBrowser"`
	// OIDCCallbackPort is the loopback port for sign-in redirects; 0 picks a free one each time.
	OIDCCallbackPort int `json:"oidcCallbackPort"`
	// RootKeys are the trusted web module publisher keys (64 hex characters each). This computer's hub reads them
	// when it starts; the window uses them on its next load.
	RootKeys []string `json:"rootKeys"`
}

// UpdateSettings validates and saves s as a whole.
func (a *App) UpdateSettings(s AppSettings) (BootConfig, error) {
	switch s.OIDCBrowser {
	case "system", "local":
	default:
		return BootConfig{}, fmt.Errorf("sign-in browser must be \"system\" or \"local\", not %q", s.OIDCBrowser)
	}
	if s.OIDCCallbackPort < 0 || s.OIDCCallbackPort > 65535 || (s.OIDCCallbackPort > 0 && s.OIDCCallbackPort < 1024) {
		return BootConfig{}, errors.New("callback port must be 0 (any free port) or between 1024 and 65535")
	}
	var keys []string
	for _, k := range s.RootKeys {
		k = strings.ToLower(strings.TrimSpace(k))
		if k == "" {
			continue
		}
		if !isHex64(k) {
			return BootConfig{}, fmt.Errorf("publisher key %q is not 64 hex characters", k)
		}
		keys = appendUnique(keys, k)
	}
	a.mu.Lock()
	a.cfg.OIDCBrowser = s.OIDCBrowser
	a.cfg.OIDCCallbackPort = s.OIDCCallbackPort
	a.cfg.RootKeys = keys
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// RenameProfile changes the name a saved hub is listed under.
func (a *App) RenameProfile(id, name string) (BootConfig, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return BootConfig{}, errors.New("name is required")
	}
	a.mu.Lock()
	found := false
	for i := range a.cfg.SavedProfiles {
		if a.cfg.SavedProfiles[i].ID == id {
			a.cfg.SavedProfiles[i].Name = name
			found = true
		}
	}
	if !found {
		a.mu.Unlock()
		return BootConfig{}, fmt.Errorf("profile %q not found", id)
	}
	if a.cfg.Remote != nil && "direct:"+a.cfg.Remote.BaseURL == id {
		a.cfg.Remote.Name = name
	}
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// RemovePeer removes a federated peer hub from the embedded local hub and config.
func (a *App) RemovePeer(id string) (BootConfig, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return BootConfig{}, errors.New("peer id is required")
	}
	a.mu.Lock()
	h := a.hub
	a.mu.Unlock()
	if h != nil {
		if err := h.RemovePeer(a.baseCtx(), id); err != nil {
			return BootConfig{}, err
		}
	}

	a.mu.Lock()
	out := a.cfg.Peers[:0]
	for _, p := range a.cfg.Peers {
		if p.ID != id {
			out = append(out, p)
		}
	}
	a.cfg.Peers = out
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// SelectProfile activates a saved profile by ID.
func (a *App) SelectProfile(id string) (BootConfig, error) {
	id = strings.TrimSpace(id)
	a.mu.Lock()
	var found *SavedProfile
	for i := range a.cfg.SavedProfiles {
		if a.cfg.SavedProfiles[i].ID == id {
			cp := a.cfg.SavedProfiles[i]
			found = &cp
			break
		}
	}
	if found == nil {
		a.mu.Unlock()
		return BootConfig{}, fmt.Errorf("profile %q not found", id)
	}
	// The hub's own keys stay with it (ScopedKeys); they are not added to the keys every hub's modules may use.
	a.cfg.ActiveProfileID = found.ID
	if found.Kind == "user-link" {
		a.cfg.Remote = nil
		err := saveDesktopConfig(a.configPath, a.cfg)
		a.mu.Unlock()
		if err != nil {
			return BootConfig{}, err
		}
		if found.Token == "" {
			return BootConfig{}, errors.New("sign in to this hub again")
		}
		if err := a.ensureUserLink(*found); err != nil {
			return BootConfig{}, err
		}
		return a.HubConfig(), nil
	}
	if found.Kind == "direct" {
		a.cfg.Remote = &RemoteConfig{
			Name:    found.Name,
			BaseURL: found.BaseURL,
			Token:   found.Token,
			Auth:    found.Auth,
		}
	} else {
		a.cfg.Remote = nil
	}
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	if found.Kind == "peer" {
		return BootConfig{}, errors.New("hubs linked by invite are no longer supported: forget this one and add the hub by its address")
	}
	return a.HubConfig(), nil
}

// SignOut drops the saved sign-in of a direct hub and keeps the hub in the saved list, so signing in again is one
// step. An empty id means the active hub. If that hub is the one in use, the app goes back to the local hub.
func (a *App) SignOut(id string) (BootConfig, error) {
	id = strings.TrimSpace(id)
	a.mu.Lock()
	if id == "" {
		id = a.cfg.ActiveProfileID
	}
	if id == "" && a.cfg.Remote != nil {
		id = "direct:" + a.cfg.Remote.BaseURL
	}
	found := false
	var linkID string
	for i := range a.cfg.SavedProfiles {
		if p := &a.cfg.SavedProfiles[i]; p.ID == id {
			p.Token, p.RefreshToken, p.TokenExpiry = "", "", time.Time{}
			found = true
			a.markSignedOutLocked(profileBaseURL(*p))
			if p.Kind == "user-link" {
				linkID = p.LinkID
			}
		}
	}
	if linkID != "" {
		defer a.stopUserLink(linkID)
	}
	if !found && (a.cfg.Remote == nil || "direct:"+a.cfg.Remote.BaseURL != id) {
		a.mu.Unlock()
		return BootConfig{}, fmt.Errorf("profile %q not found", id)
	}
	if a.cfg.Remote != nil && "direct:"+a.cfg.Remote.BaseURL == id {
		a.markSignedOutLocked(a.cfg.Remote.BaseURL)
	}
	a.leaveRemoteLocked(id)
	a.removeOIDCTokensLocked()
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// profileBaseURL is the web origin a saved hub signs in at.
func profileBaseURL(p SavedProfile) string {
	if p.BaseURL == "" && p.Peer != nil {
		return p.Peer.WebBaseURL
	}
	return p.BaseURL
}

func (a *App) markSignedOutLocked(baseURL string) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" || slices.Contains(a.cfg.SignedOut, baseURL) {
		return
	}
	a.cfg.SignedOut = append(a.cfg.SignedOut, baseURL)
}

// DeleteProfile forgets a saved hub: its sign-in, its entry in the list and, for a peer, its federation. If it is
// the hub in use, the app goes back to the local hub.
func (a *App) DeleteProfile(id string) (BootConfig, error) {
	id = strings.TrimSpace(id)
	a.mu.Lock()
	var peerID, linkID string
	out := make([]SavedProfile, 0, len(a.cfg.SavedProfiles))
	for _, p := range a.cfg.SavedProfiles {
		if p.ID != id {
			out = append(out, p)
			continue
		}
		a.markSignedOutLocked(profileBaseURL(p))
		if p.Kind == "peer" && p.Peer != nil {
			peerID = p.Peer.ID
		} else if p.Kind == "user-link" {
			linkID = p.LinkID
		}
	}
	if linkID != "" {
		defer a.stopUserLink(linkID)
	}
	a.cfg.SavedProfiles = out
	a.leaveRemoteLocked(id)
	a.removeOIDCTokensLocked()
	err := saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	if peerID != "" {
		a.mu.Lock()
		linked := false
		for _, p := range a.cfg.Peers {
			linked = linked || p.ID == peerID
		}
		a.mu.Unlock()
		if linked {
			if _, err := a.RemovePeer(peerID); err != nil {
				return BootConfig{}, err
			}
		}
	}
	return a.HubConfig(), nil
}

// leaveRemoteLocked goes back to the local hub when the profile id is the one in use. Callers hold a.mu.
func (a *App) leaveRemoteLocked(id string) {
	inUse := a.cfg.ActiveProfileID == id || (a.cfg.Remote != nil && "direct:"+a.cfg.Remote.BaseURL == id)
	if !inUse {
		return
	}
	a.cfg.ActiveProfileID = ""
	if a.cfg.Remote != nil && "direct:"+a.cfg.Remote.BaseURL == id {
		a.cfg.Remote = nil
		if a.wtBridge != nil {
			_ = a.wtBridge.Close()
			a.wtBridge = nil
		}
	}
}

// removeOIDCTokensLocked deletes the copy of the last OIDC sign-in kept next to the config. Callers hold a.mu.
func (a *App) removeOIDCTokensLocked() {
	if p := a.oidcTokenStorePathLocked(); p != "" {
		_ = os.Remove(p)
	}
}

// EnsureWTBridge starts (or reuses) a loopback WS <-> HTTP/3 WebTransport bridge
// targeting remoteBaseURL and returns its loopback HTTP baseUrl for Direct Mode
// when window.WebTransport is unavailable in the WebView.
func (a *App) EnsureWTBridge(remoteBaseURL string) (string, error) {
	remoteBaseURL = strings.TrimRight(strings.TrimSpace(remoteBaseURL), "/")
	if remoteBaseURL == "" {
		return "", errors.New("remoteBaseURL is required")
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.wtBridge != nil && a.wtBridge.RemoteBaseURL() == remoteBaseURL {
		return a.wtBridge.BaseURL(), nil
	}
	if a.wtBridge != nil {
		_ = a.wtBridge.Close()
		a.wtBridge = nil
	}
	bridge, err := localhub.StartWTBridge(localhub.WTBridgeOptions{
		RemoteBaseURL: remoteBaseURL,
		Logger:        a.log,
	})
	if err != nil {
		return "", err
	}
	a.wtBridge = bridge
	return bridge.BaseURL(), nil
}

func (a *App) baseCtx() context.Context {
	if a.ctx != nil {
		return a.ctx
	}
	return context.Background()
}

func (a *App) oidcTokenStorePathLocked() string {
	if a.configPath == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(a.configPath), "oidc-tokens.json")
}

func (a *App) attachBuiltInDesktopNode(ctx context.Context, inst *localhub.Instance) error {
	fb := nd.NewFacet("desktop", "1.0.0")
	svc := fb.Service("Desktop")
	svc.Method("info", nd.Unit, nd.String, func(ctx context.Context, c *session.ServerCall) (any, error) {
		b, _ := json.Marshal(map[string]any{
			"os":           runtime.GOOS,
			"arch":         runtime.GOARCH,
			"webtransport": inst.Info.WebTransport,
			"websocket":    inst.Info.WebSocket,
		})
		return string(b), nil
	}, nd.Idempotent())
	// Desktop.forward: a local port joined to a byte-stream method through
	// the hub, such as a host's port forward for an RDP client.
	var mu sync.Mutex
	var self *nd.Node
	forward.Add(fb, svc, func() *nd.Node { mu.Lock(); defer mu.Unlock(); return self }, forward.SystemOpener)
	f := fb.MustBuild()
	f.Def.Annotations["app.locality"] = cbor.AppendText(nil, "local")
	n, err := inst.AttachLocalNode(ctx, "desktop", f)
	if err != nil {
		return err
	}
	mu.Lock()
	self = n
	mu.Unlock()
	return inst.AllowCalls(ctx, "desktop")
}

func (a *App) resolveConfigPath() string {
	if a.flags.ConfigPath != "" {
		return a.flags.ConfigPath
	}
	if p := os.Getenv("SPARROW_DESKTOP_CONFIG"); p != "" {
		return p
	}
	if dir, err := os.UserConfigDir(); err == nil {
		name := a.flags.DefaultConfigDir
		if name == "" {
			name = "sparrow-desktop"
		}
		return filepath.Join(dir, name, "config.json")
	}
	return ""
}

func loadDesktopConfig(path string) DesktopConfig {
	if path == "" {
		return DesktopConfig{}
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return DesktopConfig{}
	}
	var cfg DesktopConfig
	if err := json.Unmarshal(b, &cfg); err != nil {
		slog.Warn("ignoring malformed desktop config", "path", path, "err", err)
		return DesktopConfig{}
	}
	return cfg
}

func saveDesktopConfig(path string, cfg DesktopConfig) error {
	if path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0o600)
}

func appendUnique(xs []string, v string) []string {
	for _, x := range xs {
		if x == v {
			return xs
		}
	}
	return append(xs, v)
}

func upsertPeer(peers []localhub.PeerConfig, p localhub.PeerConfig) []localhub.PeerConfig {
	for i := range peers {
		if peers[i].ID == p.ID {
			peers[i] = p
			return peers
		}
	}
	return append(peers, p)
}

func upsertProfile(profiles []SavedProfile, p SavedProfile) []SavedProfile {
	for i := range profiles {
		if profiles[i].ID == p.ID {
			profiles[i] = p
			return profiles
		}
	}
	return append(profiles, p)
}

func defaultProfileName(baseURL string) string {
	if u, err := url.Parse(baseURL); err == nil && u.Host != "" {
		return u.Host
	}
	return baseURL
}
