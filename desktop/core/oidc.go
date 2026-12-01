package core

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/web"
)

// OIDCProviderMeta holds the OIDC discovery metadata needed for PKCE login and refresh.
type OIDCProviderMeta struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	EndSessionEndpoint    string `json:"end_session_endpoint,omitempty"`
}

// OIDCTokens holds the OAuth2/OIDC tokens obtained via Authorization Code + PKCE.
type OIDCTokens struct {
	AccessToken  string    `json:"accessToken"`
	RefreshToken string    `json:"refreshToken,omitempty"`
	IDToken      string    `json:"idToken,omitempty"`
	ExpiresAt    time.Time `json:"expiresAt"`
	Issuer       string    `json:"issuer,omitempty"`
	ClientID     string    `json:"clientId,omitempty"`
}

// Expired reports whether the access token is expired or within skew of expiry.
func (t *OIDCTokens) Expired(skew time.Duration) bool {
	if t == nil || t.AccessToken == "" {
		return true
	}
	return time.Now().Add(skew).After(t.ExpiresAt)
}

// OIDCLoginOptions configures an RFC 8252 loopback OIDC PKCE (S256) login.
type OIDCLoginOptions struct {
	Issuer         string
	ClientID       string
	Scopes         []string
	CallbackPort   int    // 0 = ephemeral 127.0.0.1:0
	Mode           string // "system" (default) or "local"
	OpenURL        func(string)
	LocalDoneURL   string
	OnComplete     func(*OIDCTokens, error)
	HTTPClient     *http.Client
	TokenStorePath string
	// Prompt is passed as the OIDC prompt parameter when set, e.g. "login" to make the provider ask for credentials
	// again even though it still has a session.
	Prompt string
}

// OIDCAuthSession tracks an in-flight OIDC loopback callback flow.
type OIDCAuthSession struct {
	AuthURL     string
	RedirectURI string
	Mode        string

	srv    *http.Server
	result chan oidcResult
	once   sync.Once
}

type oidcResult struct {
	tokens *OIDCTokens
	err    error
}

// GeneratePKCE generates a high-entropy RFC 7636 PKCE verifier and its S256 challenge.
func GeneratePKCE() (verifier, challenge string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	verifier = base64.RawURLEncoding.EncodeToString(buf)
	sum := sha256.Sum256([]byte(verifier))
	challenge = base64.RawURLEncoding.EncodeToString(sum[:])
	return verifier, challenge, nil
}

func randomState() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// DiscoverHubAuth queries GET <baseURL>/sparrow/auth to discover supported auth modes.
func DiscoverHubAuth(ctx context.Context, client *http.Client, baseURL string) (*web.AuthDiscovery, error) {
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if baseURL == "" {
		return nil, errors.New("oidc: hub baseURL is required")
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+web.AuthPath, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed {
		return &web.AuthDiscovery{Modes: []string{"bearer"}}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("hub auth discovery failed: HTTP %d", resp.StatusCode)
	}
	var disc web.AuthDiscovery
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&disc); err != nil {
		return nil, err
	}
	if len(disc.Modes) == 0 {
		disc.Modes = []string{"bearer"}
	}
	return &disc, nil
}

// DiscoverOIDCProvider fetches <issuer>/.well-known/openid-configuration.
func DiscoverOIDCProvider(ctx context.Context, client *http.Client, issuer string) (*OIDCProviderMeta, error) {
	issuer = strings.TrimRight(strings.TrimSpace(issuer), "/")
	if issuer == "" {
		return nil, errors.New("oidc: issuer is required")
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, issuer+"/.well-known/openid-configuration", nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("oidc discovery failed: HTTP %d", resp.StatusCode)
	}
	var meta OIDCProviderMeta
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&meta); err != nil {
		return nil, err
	}
	if meta.AuthorizationEndpoint == "" || meta.TokenEndpoint == "" {
		return nil, errors.New("oidc discovery missing authorization_endpoint or token_endpoint")
	}
	return &meta, nil
}

// StartOIDCLogin starts an RFC 8252 loopback HTTP callback server on 127.0.0.1
// and returns an OIDCAuthSession with the S256 PKCE authorization URL.
//
// If Mode is "system" (default) and OpenURL is provided, it opens the URL immediately.
// If Mode is "local", the caller opens AuthURL inside the Wails WebView and waits for completion.
func StartOIDCLogin(ctx context.Context, opts OIDCLoginOptions) (*OIDCAuthSession, error) {
	if strings.TrimSpace(opts.Issuer) == "" || strings.TrimSpace(opts.ClientID) == "" {
		return nil, errors.New("oidc: issuer and clientId are required")
	}
	mode := strings.TrimSpace(opts.Mode)
	if mode == "" {
		mode = "system"
	}
	if mode != "system" && mode != "local" {
		return nil, fmt.Errorf("oidc: unsupported login mode %q", mode)
	}
	hc := opts.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 15 * time.Second}
	}
	scopes := opts.Scopes
	if len(scopes) == 0 {
		scopes = []string{"openid", "profile", "email", "offline_access"}
	}

	meta, err := DiscoverOIDCProvider(ctx, hc, opts.Issuer)
	if err != nil {
		return nil, err
	}
	verifier, challenge, err := GeneratePKCE()
	if err != nil {
		return nil, err
	}
	state, err := randomState()
	if err != nil {
		return nil, err
	}

	listenAddr := fmt.Sprintf("127.0.0.1:%d", opts.CallbackPort)
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		return nil, fmt.Errorf("oidc loopback listen %s: %w", listenAddr, err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	redirectURI := fmt.Sprintf("http://127.0.0.1:%d/callback", port)

	au, err := url.Parse(meta.AuthorizationEndpoint)
	if err != nil {
		_ = ln.Close()
		return nil, fmt.Errorf("oidc authorization_endpoint: %w", err)
	}
	q := au.Query()
	q.Set("response_type", "code")
	q.Set("client_id", opts.ClientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("scope", strings.Join(scopes, " "))
	q.Set("state", state)
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	if opts.Prompt != "" {
		q.Set("prompt", opts.Prompt)
	}
	au.RawQuery = q.Encode()

	sess := &OIDCAuthSession{
		AuthURL:     au.String(),
		RedirectURI: redirectURI,
		Mode:        mode,
		result:      make(chan oidcResult, 1),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		rq := r.URL.Query()
		if errCode := rq.Get("error"); errCode != "" {
			desc := rq.Get("error_description")
			msg := errCode
			if desc != "" {
				msg += ": " + desc
			}
			writeOIDCCallbackPage(w, false, msg, opts.LocalDoneURL, mode)
			sess.finish(nil, fmt.Errorf("oidc authorization error: %s", msg))
			return
		}
		if rq.Get("state") != state {
			writeOIDCCallbackPage(w, false, "state mismatch", opts.LocalDoneURL, mode)
			sess.finish(nil, errors.New("oidc: callback state mismatch"))
			return
		}
		code := rq.Get("code")
		if code == "" {
			writeOIDCCallbackPage(w, false, "missing authorization code", opts.LocalDoneURL, mode)
			sess.finish(nil, errors.New("oidc: missing authorization code"))
			return
		}
		toks, err := exchangeOIDCCode(r.Context(), hc, meta.TokenEndpoint, opts.Issuer, opts.ClientID, code, redirectURI, verifier)
		if err != nil {
			writeOIDCCallbackPage(w, false, err.Error(), opts.LocalDoneURL, mode)
			sess.finish(nil, err)
			return
		}
		if opts.TokenStorePath != "" {
			_ = SaveOIDCTokens(opts.TokenStorePath, toks)
		}
		if opts.OnComplete != nil {
			opts.OnComplete(toks, nil)
		}
		writeOIDCCallbackPage(w, true, "Signed in to Sparrow. You may close this window.", opts.LocalDoneURL, mode)
		sess.finish(toks, nil)
	})

	sess.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = sess.srv.Serve(ln) }()

	if mode == "system" && opts.OpenURL != nil {
		opts.OpenURL(sess.AuthURL)
	}
	return sess, nil
}

func (s *OIDCAuthSession) finish(tokens *OIDCTokens, err error) {
	s.once.Do(func() {
		s.result <- oidcResult{tokens: tokens, err: err}
		go func() {
			time.Sleep(150 * time.Millisecond)
			_ = s.srv.Close()
		}()
	})
}

// Wait blocks until the loopback callback completes or ctx is cancelled.
func (s *OIDCAuthSession) Wait(ctx context.Context) (*OIDCTokens, error) {
	select {
	case res := <-s.result:
		return res.tokens, res.err
	case <-ctx.Done():
		s.Cancel()
		return nil, ctx.Err()
	}
}

// Cancel aborts the in-flight login and shuts down the loopback callback server.
func (s *OIDCAuthSession) Cancel() {
	s.once.Do(func() {
		s.result <- oidcResult{err: context.Canceled}
		_ = s.srv.Close()
	})
}

func exchangeOIDCCode(ctx context.Context, client *http.Client, tokenEndpoint, issuer, clientID, code, redirectURI, verifier string) (*OIDCTokens, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"client_id":     {clientID},
		"code":          {code},
		"redirect_uri":  {redirectURI},
		"code_verifier": {verifier},
	}
	return postTokenForm(ctx, client, tokenEndpoint, issuer, clientID, form, "")
}

func postTokenForm(ctx context.Context, client *http.Client, tokenEndpoint, issuer, clientID string, form url.Values, fallbackRefresh string) (*OIDCTokens, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("oidc token endpoint HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var wireTok struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		IDToken      string `json:"id_token"`
		ExpiresIn    int64  `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &wireTok); err != nil {
		return nil, err
	}
	if wireTok.AccessToken == "" {
		return nil, errors.New("oidc token response missing access_token")
	}
	expSec := wireTok.ExpiresIn
	if expSec <= 0 {
		expSec = 3600
	}
	rt := wireTok.RefreshToken
	if rt == "" {
		rt = fallbackRefresh
	}
	return &OIDCTokens{
		AccessToken:  wireTok.AccessToken,
		RefreshToken: rt,
		IDToken:      wireTok.IDToken,
		ExpiresAt:    time.Now().Add(time.Duration(expSec) * time.Second).Truncate(time.Second),
		Issuer:       strings.TrimRight(issuer, "/"),
		ClientID:     clientID,
	}, nil
}

// SaveOIDCTokens persists tokens to disk with 0600 permissions.
func SaveOIDCTokens(path string, tokens *OIDCTokens) error {
	if path == "" || tokens == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(tokens, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, b, 0o600)
}

// LoadOIDCTokens reads persisted OIDC tokens from disk.
func LoadOIDCTokens(path string) (*OIDCTokens, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var t OIDCTokens
	if err := json.Unmarshal(b, &t); err != nil {
		return nil, err
	}
	return &t, nil
}

func writeOIDCCallbackPage(w http.ResponseWriter, ok bool, message, localDoneURL, mode string) {
	if ok && mode == "local" && (strings.HasPrefix(localDoneURL, "http://") || strings.HasPrefix(localDoneURL, "https://")) {
		w.Header().Set("Location", localDoneURL)
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	if !ok {
		w.WriteHeader(http.StatusBadRequest)
	}
	title := "Sparrow sign-in"
	heading := "Signed in to Sparrow"
	if !ok {
		heading = "Sign-in failed"
	}
	autoClose := ""
	if ok {
		autoClose = `<script>try{window.opener&&window.opener.postMessage({type:'sparrow-oidc-done'},'*');}catch(e){} setTimeout(function(){window.close();},400);</script>`
	}
	// Same neutral palette as the desktop's built-in UI (packages/ui/src/sparrow-ui.css, served as /lib/sparrow-client/ui/sparrow-ui.css), with Sparrow's icon.
	_, _ = fmt.Fprintf(w, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>%s</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0c0c;color:#ededed;font:400 14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;}
.card{display:flex;flex-direction:column;align-items:center;gap:12px;max-width:420px;padding:28px 32px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:#111;text-align:center;}
h1{margin:0;font-size:17px;font-weight:600;}p{margin:0;color:#a8a8a8;}.failed h1{color:#ff6369;}</style></head>
<body><div class="card%s">%s<h1>%s</h1><p>%s</p></div>%s</body></html>`,
		title, map[bool]string{true: "", false: " failed"}[ok], sparrowIconSVG, heading, html.EscapeString(message), autoClose)
}

// sparrowIconSVG is brand/icons/sparrow-icon.svg from aiviarium/.github, inlined for the callback page.
const sparrowIconSVG = `<svg width="48" height="48" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#B5D94C" d="M4 35 L13 28 C10 21 6 12 8 4 C11 6 13 10 14 13 L15 9 C18 12 19 16 20 19 L21 15 C25 19 26 23 27 25 C28 18 31 15 36 15 C41 15 43 18 43 21 L47 23 L43 26 C40 34 34 39 26 40 C21 41 16 38 14 36 L7 40 L6 37 L3 37Z"/><path fill="#495720" d="M8 4 C11 12 11 22 24 29 C18 34 13 30 11 25 C8 18 6 9 8 4Z M28 21 C29 14 39 12 43 21 C37 18 33 21 31 24Z M43 21 L47 23 L43 26Z"/><path fill="#DDEC9C" d="M31 25 C34 22 39 23 41 26 C38 33 34 35 31 32Z M16 35 C21 38 27 37 31 34 C27 40 20 40 16 35Z"/><path fill="#18181B" d="M36 23 C36 21 39 21 39 23 C39 25 36 25 36 23Z"/></svg>`
