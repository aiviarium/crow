package core

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/aiviarium/sparrow/go/web"
)

const (
	keyA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	keyB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
)

type recShell struct {
	mu     sync.Mutex
	events []string
	data   []any
}

func (s *recShell) OpenURL(string) error { return nil }
func (s *recShell) Emit(name string, data any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.events = append(s.events, name)
	s.data = append(s.data, data)
}
func (s *recShell) ReloadApp()  {}
func (s *recShell) ShowWindow() {}

func trustApp(t *testing.T) (*App, *recShell) {
	a := NewApp(CLIFlags{})
	a.configPath = filepath.Join(t.TempDir(), "config.json")
	sh := &recShell{}
	Control(a).SetShell(sh)
	return a, sh
}

// A key accepted when linking is trusted for that hub only, never for every hub.
func TestLinkTrustIsScopedToTheHub(t *testing.T) {
	a, _ := trustApp(t)
	cfg, err := a.SaveRemote("Prod", "https://hub.example.com", "tok", keyA)
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.RootKeys) != 0 {
		t.Fatalf("the key became global: %v", cfg.RootKeys)
	}
	if len(cfg.ScopedKeys) != 1 || cfg.ScopedKeys[0].Prefix != "" || cfg.ScopedKeys[0].Keys[0] != keyA {
		t.Fatalf("scoped %+v", cfg.ScopedKeys)
	}
	// Signing in again without a key keeps the trust.
	if cfg, _ = a.SaveRemote("Prod", "https://hub.example.com", "tok2", ""); len(cfg.ScopedKeys) != 1 {
		t.Fatalf("trust lost on sign-in: %+v", cfg.ScopedKeys)
	}
	// On the local hub, a direct hub's keys do not apply.
	if cfg, _ = a.ClearRemote(); len(cfg.ScopedKeys) != 0 {
		t.Fatalf("direct hub's keys used on the local hub: %+v", cfg.ScopedKeys)
	}
	// A hub linked through this computer: its keys cover its "<link id>/" facets.
	a.mu.Lock()
	a.cfg.SavedProfiles = append(a.cfg.SavedProfiles, SavedProfile{ID: "user:https://cloud.example", Kind: "user-link", LinkID: "cloud", BaseURL: "https://cloud.example", RootKeys: []string{keyB}})
	a.mu.Unlock()
	cfg = a.HubConfig()
	if len(cfg.ScopedKeys) != 1 || cfg.ScopedKeys[0].Prefix != "cloud/" || cfg.ScopedKeys[0].Keys[0] != keyB {
		t.Fatalf("user link scope %+v", cfg.ScopedKeys)
	}
	if _, err := a.SaveRemote("x", "https://x.example", "", "abc"); err == nil {
		t.Fatal("a malformed key was accepted")
	}
}

func TestTrustHubKeysChecksTheKeyID(t *testing.T) {
	a, _ := trustApp(t)
	if _, err := a.SaveRemote("Prod", "https://hub.example.com", "tok", ""); err != nil {
		t.Fatal(err)
	}
	id := "direct:https://hub.example.com"
	if _, err := a.TrustHubKeys(id, keyB, KeyID(keyA)); err == nil || !strings.Contains(err.Error(), "does not sign") {
		t.Fatalf("a key that does not match the modules was trusted: %v", err)
	}
	cfg, err := a.TrustHubKeys(id, keyA, KeyID(keyA))
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.ScopedKeys) != 1 || cfg.ScopedKeys[0].Keys[0] != keyA || len(cfg.RootKeys) != 0 {
		t.Fatalf("after trust: scoped %+v global %v", cfg.ScopedKeys, cfg.RootKeys)
	}
	// This computer's own hub: the keys in settings.
	if cfg, err = a.TrustHubKeys("", keyB, ""); err != nil || len(cfg.RootKeys) != 1 {
		t.Fatalf("local trust: %v %v", cfg.RootKeys, err)
	}
	if _, err := a.TrustHubKeys("nope", keyA, ""); err == nil {
		t.Fatal("unknown hub accepted")
	}
}

// When the hub advertises other keys, the old trust goes and the new keys wait for the person.
func TestChangedPublisherAsksAgain(t *testing.T) {
	adv := web.AuthDiscovery{Modes: []string{"bearer"}, Modules: &web.ModulePublisher{Publisher: "Acme", Keys: []string{keyA}}}
	var mu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		_ = json.NewEncoder(w).Encode(adv)
	}))
	defer srv.Close()

	a, sh := trustApp(t)
	if _, err := a.SaveRemote("Acme", srv.URL, "tok", keyA); err != nil {
		t.Fatal(err)
	}
	a.checkPublishers(context.Background())
	if cfg := a.HubConfig(); len(cfg.ScopedKeys) != 1 || cfg.SavedProfiles[0].Publisher != "Acme" || len(sh.events) != 0 {
		t.Fatalf("unchanged publisher: %+v %v", cfg.SavedProfiles, sh.events)
	}

	mu.Lock()
	adv.Modules.Keys = []string{keyB}
	mu.Unlock()
	a.checkPublishers(context.Background())
	cfg := a.HubConfig()
	p := cfg.SavedProfiles[0]
	if len(p.RootKeys) != 0 || len(p.PendingKeys) != 1 || p.PendingKeys[0] != keyB || len(cfg.ScopedKeys) != 0 {
		t.Fatalf("after the change: %+v scoped %+v", p, cfg.ScopedKeys)
	}
	if len(sh.events) != 1 || sh.events[0] != "sparrow:trust" || sh.data[0].(TrustEvent).Keys[0] != keyB {
		t.Fatalf("events %v %+v", sh.events, sh.data)
	}
	// Accepting the new key trusts it and clears the question.
	cfg, err := a.TrustHubKeys(p.ID, keyB, "")
	if err != nil {
		t.Fatal(err)
	}
	if p := cfg.SavedProfiles[0]; len(p.PendingKeys) != 0 || len(cfg.ScopedKeys) != 1 || cfg.ScopedKeys[0].Keys[0] != keyB {
		t.Fatalf("after accepting: %+v", cfg)
	}
}
