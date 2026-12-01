package core

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Module trust per hub.
//
// A hub says who signs its web modules in GET /sparrow/auth (web.AuthDiscovery.Modules). When the person links a
// hub, the sign-in flow shows that publisher and its key's fingerprint and, once they accept, the key is kept on
// the hub's saved entry (SavedProfile.RootKeys). It is trusted for that hub's modules only: the window gets it in
// BootConfig.ScopedKeys with the facet prefix the hub's modules arrive under, "" for the hub the window talks to
// directly and "<link id>/" for a hub linked through this computer. The keys in DesktopConfig.RootKeys (settings)
// still count for every hub.
//
// When a hub later advertises different keys, the old trust is dropped and the new keys wait in PendingKeys until
// the person accepts them (the "sparrow:trust" event tells the window).

// ScopedKeys are module keys trusted only for modules whose facet starts with Prefix.
type ScopedKeys struct {
	Prefix    string   `json:"prefix"`
	ProfileID string   `json:"profileId"`
	Name      string   `json:"name"`
	Keys      []string `json:"keys"`
}

// TrustEvent is emitted as "sparrow:trust" when a hub's advertised module keys no longer match the trusted ones.
type TrustEvent struct {
	ProfileID string   `json:"profileId"`
	Name      string   `json:"name"`
	Publisher string   `json:"publisher,omitempty"`
	Keys      []string `json:"keys"`
}

// KeyID is how a module signature names its key (spec 9.5): the first 16 bytes of the key's SHA-256, in hex.
func KeyID(keyHex string) string {
	b, err := hex.DecodeString(keyHex)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:16])
}

// parseKeys reads one hex Ed25519 key or several separated by commas or spaces.
func parseKeys(s string) ([]string, error) {
	var out []string
	for _, k := range strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return r == ',' || r == ' ' || r == '\n' }) {
		if !isHex64(k) {
			return nil, fmt.Errorf("publisher key %q is not 64 hex characters", k)
		}
		out = appendUnique(out, k)
	}
	return out, nil
}

// keepTrustLocked sets the keys a hub's saved entry trusts: keys when given, else what the entry trusted before.
func (a *App) keepTrustLocked(p *SavedProfile, keys []string) {
	for _, old := range a.cfg.SavedProfiles {
		if old.ID == p.ID {
			p.RootKeys, p.PendingKeys, p.Publisher = old.RootKeys, old.PendingKeys, old.Publisher
		}
	}
	if len(keys) > 0 {
		p.RootKeys = keys
		p.PendingKeys = nil
	}
}

// scopedKeysLocked lists the keys trusted per hub, for the window.
func (a *App) scopedKeysLocked() []ScopedKeys {
	out := []ScopedKeys{}
	for _, p := range a.cfg.SavedProfiles {
		if len(p.RootKeys) == 0 {
			continue
		}
		switch {
		case p.Kind == "user-link" && p.LinkID != "":
			out = append(out, ScopedKeys{Prefix: p.LinkID + "/", ProfileID: p.ID, Name: p.Name, Keys: slices.Clone(p.RootKeys)})
		case p.Kind == "direct" && a.cfg.Remote != nil && p.ID == "direct:"+a.cfg.Remote.BaseURL:
			out = append(out, ScopedKeys{Prefix: "", ProfileID: p.ID, Name: p.Name, Keys: slices.Clone(p.RootKeys)})
		}
	}
	return out
}

// TrustHubKeys trusts keys for the modules of one saved hub (profileID), or of this computer's own hub when
// profileID is empty (then they join the keys in settings). keys is one hex key or several separated by commas.
// With keyID set, one of the keys must be the key that id names, so a pasted key is checked against the modules
// it should unblock.
func (a *App) TrustHubKeys(profileID, keys, keyID string) (BootConfig, error) {
	ks, err := parseKeys(keys)
	if err != nil {
		return BootConfig{}, err
	}
	if len(ks) == 0 {
		return BootConfig{}, errors.New("no key to trust")
	}
	if keyID = strings.ToLower(strings.TrimSpace(keyID)); keyID != "" && !slices.ContainsFunc(ks, func(k string) bool { return KeyID(k) == keyID }) {
		return BootConfig{}, errors.New("that key does not sign these modules")
	}
	a.mu.Lock()
	if profileID == "" {
		for _, k := range ks {
			a.cfg.RootKeys = appendUnique(a.cfg.RootKeys, k)
		}
	} else {
		i := slices.IndexFunc(a.cfg.SavedProfiles, func(p SavedProfile) bool { return p.ID == profileID })
		if i < 0 {
			a.mu.Unlock()
			return BootConfig{}, fmt.Errorf("profile %q not found", profileID)
		}
		p := &a.cfg.SavedProfiles[i]
		for _, k := range ks {
			p.RootKeys = appendUnique(p.RootKeys, k)
		}
		p.PendingKeys = slices.DeleteFunc(p.PendingKeys, func(k string) bool { return slices.Contains(ks, k) })
		if len(p.PendingKeys) == 0 {
			p.PendingKeys = nil
		}
	}
	err = saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if err != nil {
		return BootConfig{}, err
	}
	return a.HubConfig(), nil
}

// checkPublishers asks every saved hub whose keys are trusted which keys it advertises now. A hub whose keys
// changed loses its trust and waits for the person (PendingKeys, "sparrow:trust"). Hubs that advertise nothing or
// cannot be reached keep what they have.
func (a *App) checkPublishers(ctx context.Context) {
	a.mu.Lock()
	var todo []SavedProfile
	for _, p := range a.cfg.SavedProfiles {
		if len(p.RootKeys) > 0 && p.BaseURL != "" {
			todo = append(todo, p)
		}
	}
	a.mu.Unlock()
	for _, p := range todo {
		cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		disc, err := DiscoverHubAuth(cctx, nil, p.BaseURL)
		cancel()
		if err != nil || disc == nil || disc.Modules == nil || len(disc.Modules.Keys) == 0 {
			continue
		}
		adv, err := parseKeys(strings.Join(disc.Modules.Keys, ","))
		if err != nil || len(adv) == 0 {
			continue
		}
		a.applyAdvertised(p.ID, disc.Modules.Publisher, adv)
	}
}

// applyAdvertised compares a hub's advertised keys with the trusted ones.
func (a *App) applyAdvertised(profileID, publisher string, adv []string) {
	a.mu.Lock()
	i := slices.IndexFunc(a.cfg.SavedProfiles, func(p SavedProfile) bool { return p.ID == profileID })
	if i < 0 {
		a.mu.Unlock()
		return
	}
	p := &a.cfg.SavedProfiles[i]
	p.Publisher = publisher
	changed := !sameKeys(p.RootKeys, adv)
	if changed {
		p.RootKeys = nil
		p.PendingKeys = adv
	}
	ev := TrustEvent{ProfileID: p.ID, Name: p.Name, Publisher: publisher, Keys: slices.Clone(adv)}
	_ = saveDesktopConfig(a.configPath, a.cfg)
	a.mu.Unlock()
	if changed {
		a.log.Warn("a hub's module publisher changed; asking before trusting it", "hub", ev.Name)
		a.emit("sparrow:trust", ev)
	}
}

func sameKeys(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for _, k := range a {
		if !slices.Contains(b, k) {
			return false
		}
	}
	return true
}
