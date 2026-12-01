package core

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/helightdev/crow/desktop/localhub"
)

func TestSignInError(t *testing.T) {
	if got := signInError(context.Canceled); !errors.Is(got, ErrSignInCancelled) {
		t.Fatalf("canceled: got %v", got)
	}
	if got := signInError(fmt.Errorf("wait: %w", context.DeadlineExceeded)); !errors.Is(got, ErrSignInTimedOut) {
		t.Fatalf("deadline: got %v", got)
	}
	other := errors.New("token endpoint said no")
	if got := signInError(other); got != other {
		t.Fatalf("other: got %v", got)
	}
}

func TestPendingConnectURIIsTakenOnce(t *testing.T) {
	a := NewApp(CLIFlags{})
	const uri = "sparrow://connect?url=https%3A%2F%2Fhub.example.com"
	a.pendingConnectURI = uri
	if got := a.PendingConnectURI(); got != uri {
		t.Fatalf("first call returned %q", got)
	}
	if got := a.PendingConnectURI(); got != "" {
		t.Fatalf("second call returned %q", got)
	}
}

func TestCancelAndReopenWithoutSignIn(t *testing.T) {
	a := NewApp(CLIFlags{})
	a.CancelOIDCLogin() // nothing waiting: no panic
	if err := a.ReopenOIDCLogin(); err == nil {
		t.Fatal("reopen with nothing waiting should fail")
	}
}

func TestSignOutKeepsHubAndLeavesIt(t *testing.T) {
	dir := t.TempDir()
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(dir, "config.json")
	if _, err := a.SaveRemote("Prod", "https://hub.example.com", "tok", ""); err != nil {
		t.Fatal(err)
	}
	tokens := filepath.Join(dir, "oidc-tokens.json")
	if err := os.WriteFile(tokens, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := a.SignOut("")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Remote != nil || cfg.ActiveProfileID != "" {
		t.Fatalf("still on the remote: %+v", cfg.Remote)
	}
	if len(cfg.SavedProfiles) != 1 || cfg.SavedProfiles[0].Token != "" {
		t.Fatalf("profiles after sign-out: %+v", cfg.SavedProfiles)
	}
	if _, err := os.Stat(tokens); !os.IsNotExist(err) {
		t.Fatalf("oidc-tokens.json not removed: %v", err)
	}
	if _, err := a.SignOut("direct:https://nope.example"); err == nil {
		t.Fatal("unknown profile should fail")
	}
}

func TestForgetActiveHub(t *testing.T) {
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(t.TempDir(), "config.json")
	if _, err := a.SaveRemote("Prod", "https://hub.example.com", "tok", ""); err != nil {
		t.Fatal(err)
	}
	cfg, err := a.DeleteProfile("direct:https://hub.example.com")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Remote != nil || len(cfg.SavedProfiles) != 0 {
		t.Fatalf("hub not forgotten: remote=%+v profiles=%+v", cfg.Remote, cfg.SavedProfiles)
	}
}

func TestRoutesAndRecovery(t *testing.T) {
	old := ShippedRoutes
	defer func() { ShippedRoutes = old }()
	ShippedRoutes = "direct"
	if r := routes(); len(r) != 1 || r[0] != "direct" {
		t.Fatalf("routes %v", r)
	}
	ShippedRoutes = "bogus"
	if r := routes(); len(r) != 1 || r[0] != "direct" {
		t.Fatalf("routes fallback %v", r)
	}
	a := NewApp(CLIFlags{Recovery: true})
	if !a.HubConfig().Recovery {
		t.Fatal("-recovery not reported")
	}
	a.LeaveRecovery() // no window: just clears the flag
	if a.HubConfig().Recovery {
		t.Fatal("recovery still on")
	}
}

func TestUserLinkProfile(t *testing.T) {
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(t.TempDir(), "config.json")
	a.cfg.Peers = []localhub.PeerConfig{{ID: "hub.example.com"}}
	if got := a.freeLinkIDLocked("https://hub.example.com:8443"); got != "hub.example.com-8443" {
		t.Fatalf("link id %q", got)
	}
	if got := a.freeLinkIDLocked("https://hub.example.com"); got != "hub.example.com-2" {
		t.Fatalf("link id next to a peer %q", got)
	}

	a.lastOIDC["https://hub.example.com"] = &OIDCTokens{AccessToken: "at", RefreshToken: "rt", Issuer: "https://idp", ClientID: "c"}
	if _, err := a.AddUserLink("Acme", "https://hub.example.com", "at", ""); err == nil {
		t.Fatal("no local hub: starting the link should fail")
	}
	cfg := a.HubConfig()
	if len(cfg.SavedProfiles) != 1 {
		t.Fatalf("profiles %+v", cfg.SavedProfiles)
	}
	p := cfg.SavedProfiles[0]
	if p.Kind != "user-link" || p.Token != "at" || p.RefreshToken != "" || p.LinkID == "" || cfg.Remote != nil {
		t.Fatalf("profile sent to the window: %+v", p)
	}
	if a.cfg.SavedProfiles[0].RefreshToken != "rt" {
		t.Fatal("refresh token not kept")
	}

	tok, err := a.profileToken(context.Background(), p.ID, false)
	if err != nil || tok != "at" {
		t.Fatalf("token %q %v", tok, err)
	}
	if _, err := a.SignOut(p.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := a.profileToken(context.Background(), p.ID, false); err == nil {
		t.Fatal("token after sign-out")
	}
}

func TestSignOutAsksForFreshLogin(t *testing.T) {
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(t.TempDir(), "config.json")
	if _, err := a.SaveRemote("Prod", "https://hub.example.com/", "tok", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SignOut(""); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SignOut(""); err == nil || len(a.cfg.SignedOut) != 1 || a.cfg.SignedOut[0] != "https://hub.example.com" {
		t.Fatalf("signedOut %v", a.cfg.SignedOut)
	}
	a.cfg.SignedOut = nil
	if _, err := a.DeleteProfile("direct:https://hub.example.com"); err != nil {
		t.Fatal(err)
	}
	if len(a.cfg.SignedOut) != 1 {
		t.Fatalf("forget did not mark the hub: %v", a.cfg.SignedOut)
	}
}

func TestEscapeHotkeyCancelsInWindowSignIn(t *testing.T) {
	a := NewApp(CLIFlags{})
	sess := &OIDCAuthSession{Mode: "local", srv: &http.Server{}, result: make(chan oidcResult, 1)}
	a.oidcSess = sess
	a.EscapeHotkey()
	if a.oidcSess != nil || a.HubConfig().Recovery {
		t.Fatalf("sign-in not cancelled, or recovery entered: sess=%v", a.oidcSess)
	}
	if r := <-sess.result; !errors.Is(r.err, context.Canceled) {
		t.Fatalf("result %v", r.err)
	}
	a.EscapeHotkey() // nothing waiting: recovery
	if !a.HubConfig().Recovery {
		t.Fatal("recovery not entered")
	}
}

func TestUpdateSettingsAndRename(t *testing.T) {
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(t.TempDir(), "config.json")
	key := "8A88E3DD7409F195FD52DB2D3CBA5D72CA6709BF1D94121BF3748801B40F6F5C"
	cfg, err := a.UpdateSettings(AppSettings{OIDCBrowser: "local", OIDCCallbackPort: 8765, RootKeys: []string{key, " ", strings.ToLower(key)}})
	if err != nil {
		t.Fatal(err)
	}
	if cfg.OIDCBrowser != "local" || cfg.OIDCCallbackPort != 8765 || len(cfg.RootKeys) != 1 || cfg.RootKeys[0] != strings.ToLower(key) {
		t.Fatalf("saved %+v", cfg)
	}
	for _, bad := range []AppSettings{{OIDCBrowser: "chrome"}, {OIDCBrowser: "system", OIDCCallbackPort: 80}, {OIDCBrowser: "system", RootKeys: []string{"abc"}}} {
		if _, err := a.UpdateSettings(bad); err == nil {
			t.Fatalf("accepted %+v", bad)
		}
	}
	if _, err := a.SaveRemote("Prod", "https://hub.example.com", "tok", ""); err != nil {
		t.Fatal(err)
	}
	cfg, err = a.RenameProfile("direct:https://hub.example.com", "  Production ")
	if err != nil || cfg.SavedProfiles[0].Name != "Production" || cfg.Remote.Name != "Production" {
		t.Fatalf("rename: %+v %v", cfg.SavedProfiles, err)
	}
	if _, err := a.RenameProfile("direct:https://hub.example.com", ""); err == nil {
		t.Fatal("empty name accepted")
	}
}
