package core

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/client"
)

func TestDesktopOIDCPKCEAndRefresh(t *testing.T) {
	var (
		mu              sync.Mutex
		savedChallenge  string
		savedRedirect   string
		expectedCode    = "auth-code-123"
		expectedRefresh = "refresh-tok-1"
	)

	var srv *httptest.Server
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(OIDCProviderMeta{
			Issuer:                srv.URL,
			AuthorizationEndpoint: srv.URL + "/authorize",
			TokenEndpoint:         srv.URL + "/token",
		})
	})
	mux.HandleFunc("/authorize", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" {
			http.Error(w, "missing S256 PKCE", http.StatusBadRequest)
			return
		}
		mu.Lock()
		savedChallenge = q.Get("code_challenge")
		savedRedirect = q.Get("redirect_uri")
		mu.Unlock()
		http.Redirect(w, r, q.Get("redirect_uri")+"?code="+expectedCode+"&state="+q.Get("state"), http.StatusFound)
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		switch r.Form.Get("grant_type") {
		case "authorization_code":
			if r.Form.Get("code") != expectedCode {
				http.Error(w, "bad code", http.StatusBadRequest)
				return
			}
			mu.Lock()
			wantChallenge := savedChallenge
			wantRedirect := savedRedirect
			mu.Unlock()
			if r.Form.Get("redirect_uri") != wantRedirect {
				http.Error(w, "redirect_uri mismatch", http.StatusBadRequest)
				return
			}
			sum := sha256.Sum256([]byte(r.Form.Get("code_verifier")))
			gotChallenge := base64.RawURLEncoding.EncodeToString(sum[:])
			if gotChallenge != wantChallenge {
				http.Error(w, "pkce verifier mismatch", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  "access-tok-1",
				"refresh_token": expectedRefresh,
				"id_token":      "id-tok-1",
				"expires_in":    1800,
			})
		case "refresh_token":
			if r.Form.Get("refresh_token") != expectedRefresh {
				http.Error(w, "bad refresh_token", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  "access-tok-2",
				"refresh_token": "refresh-tok-2",
				"expires_in":    3600,
			})
		default:
			http.Error(w, "unsupported grant_type", http.StatusBadRequest)
		}
	})
	srv = httptest.NewServer(mux)
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	tokenFile := filepath.Join(t.TempDir(), "oidc-tokens.json")

	// 1. Test "system" mode with injectable OpenURL simulating the user's browser following /authorize -> /callback.
	var openedURL string
	sess, err := StartOIDCLogin(ctx, OIDCLoginOptions{
		Issuer:         srv.URL,
		ClientID:       "sparrow-desktop",
		Mode:           "system",
		TokenStorePath: tokenFile,
		OpenURL: func(u string) {
			openedURL = u
			go func() {
				resp, err := http.Get(u)
				if err == nil {
					_ = resp.Body.Close()
				}
			}()
		},
	})
	if err != nil {
		t.Fatalf("StartOIDCLogin(system): %v", err)
	}
	if !strings.HasPrefix(openedURL, srv.URL+"/authorize?") {
		t.Fatalf("unexpected openedURL: %q", openedURL)
	}

	toks, err := sess.Wait(ctx)
	if err != nil {
		t.Fatalf("Wait: %v", err)
	}
	if toks.AccessToken != "access-tok-1" || toks.RefreshToken != expectedRefresh {
		t.Fatalf("unexpected tokens: %+v", toks)
	}

	// Verify 0600 file persistence.
	st, err := os.Stat(tokenFile)
	if err != nil {
		t.Fatalf("stat token file: %v", err)
	}
	if perm := st.Mode().Perm(); perm != 0o600 {
		t.Fatalf("token file perm = %o, want 0600", perm)
	}
	loaded, err := LoadOIDCTokens(tokenFile)
	if err != nil || loaded.AccessToken != "access-tok-1" {
		t.Fatalf("LoadOIDCTokens: %+v, %v", loaded, err)
	}

	// 2. Test "local" mode (does not auto-open; returns AuthURL for WebView to visit).
	localSess, err := StartOIDCLogin(ctx, OIDCLoginOptions{
		Issuer:   srv.URL,
		ClientID: "sparrow-desktop",
		Mode:     "local",
		Prompt:   "login",
	})
	if err != nil {
		t.Fatalf("StartOIDCLogin(local): %v", err)
	}
	if u, _ := url.Parse(localSess.AuthURL); u.Query().Get("prompt") != "login" {
		t.Fatalf("prompt missing from %s", localSess.AuthURL)
	}
	go func() {
		resp, err := http.Get(localSess.AuthURL)
		if err == nil {
			_ = resp.Body.Close()
		}
	}()
	localToks, err := localSess.Wait(ctx)
	if err != nil || localToks.AccessToken != "access-tok-1" {
		t.Fatalf("local mode Wait: %+v, %v", localToks, err)
	}

	// 3. Test refresh token flow.
	refreshed, err := (&client.OIDC{Issuer: srv.URL, ClientID: "sparrow-desktop", HTTP: srv.Client()}).Refresh(ctx, &client.Tokens{RefreshToken: toks.RefreshToken})
	if err != nil {
		t.Fatalf("refresh: %v", err)
	}
	if refreshed.AccessToken != "access-tok-2" || refreshed.RefreshToken != "refresh-tok-2" {
		t.Fatalf("unexpected refreshed tokens: %+v", refreshed)
	}
}
