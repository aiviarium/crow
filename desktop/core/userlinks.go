package core

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/helightdev/crow/desktop/localhub"
	"github.com/aiviarium/sparrow/go/client"
	"github.com/aiviarium/sparrow/go/names"
)

// UserLinkEvent is emitted to the window as "sparrow:userlink" when a user link changes state.
type UserLinkEvent struct {
	ProfileID string `json:"profileId"`
	LinkID    string `json:"linkId"`
	Name      string `json:"name"`
	BaseURL   string `json:"baseUrl"`
	State     string `json:"state"`
	// Transport is how the link reaches the hub while connected: "WebTransport" or "WebSocket".
	Transport string `json:"transport,omitempty"`
	Error     string `json:"error,omitempty"`
}

// UserLinkStates are the running user links' states, for a window that opens after they started.
func (a *App) UserLinkStates() []UserLinkEvent {
	a.mu.Lock()
	h := a.hub
	profs := append([]SavedProfile(nil), a.cfg.SavedProfiles...)
	a.mu.Unlock()
	out := []UserLinkEvent{}
	if h == nil {
		return out
	}
	for _, p := range profs {
		if p.Kind != "user-link" {
			continue
		}
		if l := h.UserLink(p.LinkID); l != nil {
			out = append(out, UserLinkEvent{ProfileID: p.ID, LinkID: p.LinkID, Name: p.Name, BaseURL: p.BaseURL,
				State: l.State(), Transport: l.Transport()})
		}
	}
	return out
}

// AddUserLink brings a hub in through this computer's hub as the signed-in user, without a link credential on
// the hub's side. token is the access token from the sign-in (or an access key); a refresh token from the last
// OIDC sign-in to baseURL is kept with it so the link stays signed in. The window then uses the local hub.
func (a *App) AddUserLink(name, baseURL, token, rootKey string) (BootConfig, error) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	token = strings.TrimSpace(token)
	if baseURL == "" {
		return BootConfig{}, errors.New("hub baseUrl is required")
	}
	keys, err := parseKeys(rootKey)
	if err != nil {
		return BootConfig{}, err
	}
	if strings.TrimSpace(name) == "" {
		name = defaultProfileName(baseURL)
	}
	profID := "user:" + baseURL

	a.mu.Lock()
	prof := SavedProfile{ID: profID, Name: strings.TrimSpace(name), Kind: "user-link", BaseURL: baseURL, Token: token}
	for _, p := range a.cfg.SavedProfiles {
		if p.ID == profID {
			prof.LinkID = p.LinkID
		}
	}
	if prof.LinkID == "" {
		prof.LinkID = a.freeLinkIDLocked(baseURL)
	}
	if toks := a.lastOIDC[baseURL]; toks != nil && toks.AccessToken == token {
		prof.RefreshToken, prof.TokenExpiry, prof.Issuer, prof.ClientID = toks.RefreshToken, toks.ExpiresAt, toks.Issuer, toks.ClientID
	}
	a.keepTrustLocked(&prof, keys)
	a.cfg.SavedProfiles = upsertProfile(a.cfg.SavedProfiles, prof)
	a.cfg.ActiveProfileID = profID
	a.cfg.Remote = nil
	if a.wtBridge != nil {
		_ = a.wtBridge.Close()
		a.wtBridge = nil
	}
	err = saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	if err := a.startUserLink(prof); err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// UserLinkState returns the state of a saved user link ("" when it is not running).
func (a *App) UserLinkState(profileID string) string {
	a.mu.Lock()
	h := a.hub
	var linkID string
	for _, p := range a.cfg.SavedProfiles {
		if p.ID == profileID {
			linkID = p.LinkID
		}
	}
	a.mu.Unlock()
	if h == nil || linkID == "" {
		return ""
	}
	if l := h.UserLink(linkID); l != nil {
		return l.State()
	}
	return ""
}

// freeLinkIDLocked derives a local name from the hub's host that no peer or other link uses.
func (a *App) freeLinkIDLocked(baseURL string) string {
	host := baseURL
	if u, err := url.Parse(baseURL); err == nil && u.Host != "" {
		host = u.Host
	}
	var b strings.Builder
	for _, c := range strings.ToLower(host) {
		switch {
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '-', c == '.':
			b.WriteRune(c)
		default:
			b.WriteRune('-')
		}
	}
	base := strings.Trim(b.String(), ".-")
	if !names.IsNodeID(base) {
		base = "hub"
	}
	taken := map[string]bool{"desktop": true}
	for _, p := range a.cfg.Peers {
		taken[p.ID] = true
	}
	for _, p := range a.cfg.SavedProfiles {
		if p.LinkID != "" {
			taken[p.LinkID] = true
		}
	}
	id := base
	for n := 2; taken[id]; n++ {
		id = fmt.Sprintf("%s-%d", base, n)
	}
	return id
}

func (a *App) startSavedUserLinks() {
	a.mu.Lock()
	var profs []SavedProfile
	for _, p := range a.cfg.SavedProfiles {
		if p.Kind == "user-link" && p.Token != "" {
			profs = append(profs, p)
		}
	}
	a.mu.Unlock()
	for _, p := range profs {
		if err := a.startUserLink(p); err != nil {
			a.log.Warn("could not start user link", "hub", p.BaseURL, "err", err)
		}
	}
}

// ensureUserLink starts the link of a saved profile unless it runs.
func (a *App) ensureUserLink(p SavedProfile) error {
	a.mu.Lock()
	h := a.hub
	a.mu.Unlock()
	if h != nil && h.UserLink(p.LinkID) != nil {
		return nil
	}
	return a.startUserLink(p)
}

func (a *App) startUserLink(p SavedProfile) error {
	a.mu.Lock()
	h := a.hub
	a.mu.Unlock()
	if h == nil {
		return errors.New("local hub is not running")
	}
	profID := p.ID
	_, err := h.AddUserLink(a.baseCtx(), localhub.UserLinkConfig{
		ID:      p.LinkID,
		BaseURL: p.BaseURL,
		Token:   func(ctx context.Context, force bool) (string, error) { return a.profileToken(ctx, profID, force) },
		OnState: func(state string, err error) {
			ev := UserLinkEvent{ProfileID: profID, LinkID: p.LinkID, Name: p.Name, BaseURL: p.BaseURL, State: state}
			if l := h.UserLink(p.LinkID); l != nil {
				ev.Transport = l.Transport()
			}
			if err != nil {
				ev.Error = err.Error()
			}
			a.emit("sparrow:userlink", ev)
		},
		Logger: a.log,
	})
	return err
}

func (a *App) stopUserLink(linkID string) {
	a.mu.Lock()
	h := a.hub
	a.mu.Unlock()
	if h != nil {
		_ = h.RemoveUserLink(a.baseCtx(), linkID)
	}
}

// profileToken returns a saved hub's access token, renewing it with the refresh token when it has less than
// client.RenewMargin left or the hub refused it (force). A profile without a refresh token keeps its token until
// it expires.
func (a *App) profileToken(ctx context.Context, profID string, force bool) (string, error) {
	a.mu.Lock()
	var p *SavedProfile
	for i := range a.cfg.SavedProfiles {
		if a.cfg.SavedProfiles[i].ID == profID {
			cp := a.cfg.SavedProfiles[i]
			p = &cp
		}
	}
	a.mu.Unlock()
	if p == nil || p.Token == "" {
		return "", client.ErrSignedOut
	}
	if p.RefreshToken == "" || p.Issuer == "" || p.ClientID == "" {
		if force {
			return "", errors.New("the sign-in has ended and cannot be renewed here")
		}
		return p.Token, nil // no way to renew; let the hub decide
	}
	src := &client.OIDCSource{
		OIDC: &client.OIDC{Issuer: p.Issuer, ClientID: p.ClientID},
		Load: func() (*client.Tokens, error) {
			exp := p.TokenExpiry
			if exp.IsZero() {
				exp = time.Now().Add(24 * time.Hour) // unknown: use it until the hub refuses it
			}
			return &client.Tokens{AccessToken: p.Token, RefreshToken: p.RefreshToken, Expiry: exp}, nil
		},
		Save: func(t *client.Tokens) error {
			a.mu.Lock()
			defer a.mu.Unlock()
			for i := range a.cfg.SavedProfiles {
				if q := &a.cfg.SavedProfiles[i]; q.ID == profID {
					q.Token, q.TokenExpiry, q.RefreshToken = t.AccessToken, t.Expiry, t.RefreshToken
					if r := a.cfg.Remote; r != nil && q.Kind == "direct" && r.BaseURL == q.BaseURL {
						r.Token = t.AccessToken
					}
				}
			}
			if err := saveDesktopConfig(a.configPath, a.cfg); err != nil {
				a.log.Warn("could not save renewed token", "err", err)
			}
			return nil
		},
	}
	return src.Token(ctx, force)
}

// AccessToken returns a fresh access token for the hub the window talks to directly, renewing it first when it
// is about to expire. The window asks for it before every ticket, so a session outlives its first token.
func (a *App) AccessToken(baseURL string) (string, error) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	ctx, cancel := context.WithTimeout(a.baseCtx(), 30*time.Second)
	defer cancel()
	a.mu.Lock()
	var id, fallback string
	for _, p := range a.cfg.SavedProfiles {
		if p.Kind == "direct" && p.BaseURL == baseURL {
			id = p.ID
		}
	}
	if r := a.cfg.Remote; r != nil && r.BaseURL == baseURL {
		fallback = r.Token
	}
	a.mu.Unlock()
	if id == "" {
		return fallback, nil
	}
	return a.profileToken(ctx, id, false)
}
