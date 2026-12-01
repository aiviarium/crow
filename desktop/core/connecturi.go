package core

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// ConnectTarget represents a parsed sparrow:// connection string.
//
// Supported forms:
//   - sparrow://connect?url=<hub-http-url>[&rk=<hex-root-key>][&name=<label>][&auth=oidc|bearer][&tok=<token>]
type ConnectTarget struct {
	Kind       string   `json:"kind"` // "connect" or "peer"
	URL        string   `json:"url"`
	Name       string   `json:"name,omitempty"`
	RootKeys   []string `json:"rootKeys,omitempty"`
	Auth       string   `json:"auth,omitempty"`
	Token      string   `json:"token,omitempty"`
	ID         string   `json:"id,omitempty"`
	Credential string   `json:"credential,omitempty"`
	Pin        string   `json:"pin,omitempty"`
	WebBaseURL string   `json:"webBaseUrl,omitempty"`
	// PeerURL is set on a connect link that also lets this computer's hub link to the hub (with ID, Credential
	// and Pin), so one link offers both ways in.
	PeerURL string `json:"peerUrl,omitempty"`
}

func isHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

// ParseConnectURI parses and validates a sparrow://connect URI.
func ParseConnectURI(raw string) (*ConnectTarget, error) {
	trimmed := strings.TrimSpace(raw)
	if !strings.HasPrefix(trimmed, "sparrow://") {
		return nil, errors.New("connection string must start with sparrow://")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("invalid sparrow:// URI: %w", err)
	}
	kind := u.Host
	if kind == "" {
		kind = strings.TrimLeft(u.Path, "/")
	}
	q := u.Query()

	var rootKeys []string
	for _, rk := range q["rk"] {
		rk = strings.ToLower(strings.TrimSpace(rk))
		if rk == "" {
			continue
		}
		if !isHex64(rk) {
			return nil, fmt.Errorf("invalid root key (expected 64 hex chars): %s", rk)
		}
		rootKeys = append(rootKeys, rk)
	}

	switch kind {
	case "connect":
		hubURL := strings.TrimRight(strings.TrimSpace(q.Get("url")), "/")
		if hubURL == "" || (!strings.HasPrefix(hubURL, "http://") && !strings.HasPrefix(hubURL, "https://")) {
			return nil, errors.New("sparrow://connect requires an http:// or https:// url parameter")
		}
		authParam := strings.TrimSpace(q.Get("auth"))
		if authParam != "" && authParam != "oidc" && authParam != "bearer" {
			return nil, fmt.Errorf("unsupported auth mode: %s", authParam)
		}
		t := &ConnectTarget{
			Kind:     "connect",
			URL:      hubURL,
			Name:     strings.TrimSpace(q.Get("name")),
			RootKeys: rootKeys,
			Auth:     authParam,
			Token:    strings.TrimSpace(q.Get("tok")),
		}
		return t, nil

	case "peer":
		return nil, errors.New("sparrow://peer links are no longer used: open the hub by its address and choose \"Through this computer\"")
	default:
		return nil, fmt.Errorf("unknown sparrow:// target: %s", kind)
	}
}

// FormatConnectURI formats a validated ConnectTarget into a sparrow:// connection string.
func FormatConnectURI(t ConnectTarget) (string, error) {
	q := url.Values{}
	for _, rk := range t.RootKeys {
		rk = strings.ToLower(strings.TrimSpace(rk))
		if rk == "" {
			continue
		}
		if !isHex64(rk) {
			return "", fmt.Errorf("invalid root key (expected 64 hex chars): %s", rk)
		}
		q.Add("rk", rk)
	}

	switch t.Kind {
	case "connect":
		hubURL := strings.TrimRight(strings.TrimSpace(t.URL), "/")
		if hubURL == "" || (!strings.HasPrefix(hubURL, "http://") && !strings.HasPrefix(hubURL, "https://")) {
			return "", errors.New("sparrow://connect requires an http:// or https:// url")
		}
		q.Set("url", hubURL)
		if name := strings.TrimSpace(t.Name); name != "" {
			q.Set("name", name)
		}
		if auth := strings.TrimSpace(t.Auth); auth != "" {
			if auth != "oidc" && auth != "bearer" {
				return "", fmt.Errorf("unsupported auth mode: %s", auth)
			}
			q.Set("auth", auth)
		}
		if tok := strings.TrimSpace(t.Token); tok != "" {
			q.Set("tok", tok)
		}
		return "sparrow://connect?" + q.Encode(), nil

	default:
		return "", fmt.Errorf("unknown sparrow:// target: %s", t.Kind)
	}
}
