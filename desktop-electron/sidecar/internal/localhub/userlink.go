package localhub

// A user link brings a remote hub into the local hub as the signed-in user. It is a login mount: the local hub signs
// in at the remote hub's /sparrow/connect as an ordinary web client, with the user's token, and lists the facets the
// user may see there as "<id>/<facet>". The remote hub sees the user's own permissions and cannot call into this
// computer. The token comes from the app, through the credential source "user-link.<id>".

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/admin"
	"github.com/aiviarium/sparrow/go/client"
	"github.com/aiviarium/sparrow/go/names"
)

// User link states reported through UserLinkConfig.OnState.
const (
	UserLinkConnecting = "connecting"
	UserLinkConnected  = "connected"
	UserLinkOffline    = "offline"    // the remote hub cannot be reached; the local hub retries with backoff
	UserLinkSignedOut  = "signed-out" // the token source says the sign-in is over; waits for Reauthorize
)

// ErrUserLinkAuth wraps a token source's answer that the sign-in is over.
var ErrUserLinkAuth = errors.New("signed out of the hub")

// UserLinkConfig configures a user link.
type UserLinkConfig struct {
	// ID is the local name; the remote facets appear as "<ID>/<facet>".
	ID string
	// BaseURL is the remote hub's web origin, e.g. "https://hub.example.com".
	BaseURL string
	// Pin is the SHA-256 of the remote hub's SubjectPublicKeyInfo, for a hub whose certificate no CA signs (optional).
	Pin []byte
	// Token returns the access token to present. force asks for a new one because the hub refused the last.
	Token func(ctx context.Context, force bool) (string, error)
	// OnState reports state changes (UserLink* constants), with the error that caused them if any.
	OnState func(state string, err error)
	Logger  *slog.Logger
}

// UserLink is a running user link: the local hub's mount of the remote hub, and its state for the app.
type UserLink struct {
	cfg  UserLinkConfig
	inst *Instance
	log  *slog.Logger

	mu        sync.Mutex
	state     string
	signedOut error // set when the token source said the sign-in is over, until Reauthorize or a token
	closed    bool
	begun     bool             // AddUserLink has reported connecting; events before that wait in pending
	pending   *admin.NodeEvent // the newest event before then
}

// How long the link waits for a token, so that a stuck token request fails, and is retried with backoff, rather
// than wedging the mount.
var tokenTimeout = 30 * time.Second

// userLinkSource is the name of a user link's credential source.
func userLinkSource(id string) string { return "user-link." + id }

// Token is the link's credential source. Only a token source that says the sign-in is over (client.IsAuth: signed
// out, or refused for good) signs the link out; it then answers at once, without asking the app, until Reauthorize.
// Any other failure, such as the identity provider or this computer's network being down, leaves the link signed in
// and offline, retried.
func (l *UserLink) Token(ctx context.Context, force bool) (string, error) {
	l.mu.Lock()
	out := l.signedOut
	l.mu.Unlock()
	if out != nil {
		return "", out
	}
	ctx, cancel := context.WithTimeout(ctx, tokenTimeout)
	defer cancel()
	tok, err := l.cfg.Token(ctx, force)
	if err != nil {
		if client.IsAuth(err) {
			err = fmt.Errorf("%w: %w", ErrUserLinkAuth, err)
			l.mu.Lock()
			l.signedOut = err
			l.mu.Unlock()
			return "", err
		}
		return "", fmt.Errorf("fetching the token: %w", err)
	}
	return tok, nil
}

// Transport is how the local hub reaches the remote hub while connected: "WebTransport" or "WebSocket", else "".
func (l *UserLink) Transport() string {
	ep := l.inst.Hub.LinkEndpoint(l.cfg.ID)
	switch {
	case strings.HasPrefix(ep, "https://"):
		return "WebTransport"
	case strings.HasPrefix(ep, "wss://"), strings.HasPrefix(ep, "ws://"):
		return "WebSocket"
	}
	return ""
}

// State is the current state (UserLink* constants).
func (l *UserLink) State() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.state
}

// Reauthorize reconnects now, after the token source has a new token (for example after signing in again).
func (l *UserLink) Reauthorize() {
	l.mu.Lock()
	l.signedOut = nil
	l.mu.Unlock()
	l.inst.Hub.Redial(l.cfg.ID)
}

// Close stops reporting the link's state. The mount itself goes with RemoveUserLink.
func (l *UserLink) Close() {
	l.mu.Lock()
	l.closed = true
	l.mu.Unlock()
}

// begin reports connecting once the link is in place, then the newest event that came before, or else replay: how
// the mount was when the link took over from one with the same ID.
func (l *UserLink) begin(replay *admin.NodeEvent) {
	l.setState(UserLinkConnecting, nil)
	l.mu.Lock()
	l.begun = true
	ev := l.pending
	l.pending = nil
	l.mu.Unlock()
	if ev == nil {
		ev = replay
	}
	if ev != nil {
		l.nodeEvent(ev)
	}
}

// nodeEvent turns the local hub's report on the mount into the link's state.
func (l *UserLink) nodeEvent(ev *admin.NodeEvent) {
	l.mu.Lock()
	if !l.begun {
		l.pending = ev
		l.mu.Unlock()
		return
	}
	l.mu.Unlock()
	var err error
	if ev.Message != nil {
		err = errors.New(*ev.Message)
	}
	switch ev.State {
	case admin.Connected:
		l.mu.Lock()
		l.signedOut = nil
		l.mu.Unlock()
		l.setState(UserLinkConnected, nil)
	case admin.Offline:
		if ev.Message == nil {
			// A mount the hub has not dialed yet: no attempt has failed.
			return
		}
		l.mu.Lock()
		out := l.signedOut
		l.mu.Unlock()
		if out != nil {
			l.setState(UserLinkSignedOut, out)
		} else {
			l.setState(UserLinkOffline, err)
		}
	}
}

func (l *UserLink) setState(s string, err error) {
	l.mu.Lock()
	changed := l.state != s && !l.closed
	if changed {
		l.state = s
	}
	l.mu.Unlock()
	if !changed {
		return
	}
	switch t := l.Transport(); {
	case err != nil:
		l.log.Info("user link", "id", l.cfg.ID, "state", s, "err", err)
	case t != "":
		l.log.Info("user link", "id", l.cfg.ID, "state", s, "over", t)
	default:
		l.log.Info("user link", "id", l.cfg.ID, "state", s)
	}
	if l.cfg.OnState != nil {
		l.cfg.OnState(s, err)
	}
}

// ----- local hub wiring -----

// httpsOrigin checks that a base URL is a web origin a login mount takes: https://host[:port].
func httpsOrigin(base string) (string, error) {
	base = strings.TrimRight(base, "/")
	u, err := url.Parse(base)
	if err != nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("localhub: %q is not a hub's web origin", base)
	}
	if u.Scheme != "https" {
		return "", fmt.Errorf("localhub: the desktop app links hubs over HTTPS only, not %s", base)
	}
	return base, nil
}

// AddUserLink adds a login mount of the remote hub to the local hub, so the remote facets appear as
// "<cfg.ID>/<facet>" and their web modules are fetched with the user's token. Adding a link with the ID of one that
// runs replaces it.
func (i *Instance) AddUserLink(ctx context.Context, cfg UserLinkConfig) (*UserLink, error) {
	if cfg.ID == "" || cfg.BaseURL == "" || cfg.Token == nil {
		return nil, errors.New("localhub: user link needs an id, a base url and a token source")
	}
	if !names.IsNodeID(cfg.ID) {
		return nil, fmt.Errorf("localhub: user link id %q is not a valid node id", cfg.ID)
	}
	origin, err := httpsOrigin(cfg.BaseURL)
	if err != nil {
		return nil, err
	}
	l := &UserLink{cfg: cfg, inst: i, log: cfg.Logger}
	if l.log == nil {
		l.log = slog.Default()
	}
	mount := admin.MountLogin{Origin: origin, Source: userLinkSource(cfg.ID), Pin: cfg.Pin}

	i.mu.Lock()
	prev, had := i.doc.Nodes[cfg.ID]
	// The source must be there before the commit: the hub refuses a document that names a source it does not know.
	old := i.setLink(cfg.ID, l)
	i.doc.Nodes[cfg.ID] = &admin.NodeConfig{Link: admin.Mounted(admin.Mount{Login: &mount})}
	if err := i.commitLocked(ctx); err != nil {
		if had {
			i.doc.Nodes[cfg.ID] = prev
		} else {
			delete(i.doc.Nodes, cfg.ID)
		}
		i.setLink(cfg.ID, old)
		i.mu.Unlock()
		return nil, err
	}
	last, seen := i.nodeStates[cfg.ID]
	i.mu.Unlock()
	if old != nil {
		old.Close()
	}
	// The same mount stays up through a link added again, so no new event may say how it is.
	var replay *admin.NodeEvent
	if had && seen {
		replay = &last
	}
	// OnState runs without the instance's lock held, since it may ask the instance for the link.
	l.begin(replay)
	return l, nil
}

// RemoveUserLink removes a user link's mount from the local hub.
func (i *Instance) RemoveUserLink(ctx context.Context, id string) error {
	i.mu.Lock()
	prev, had := i.doc.Nodes[id]
	delete(i.doc.Nodes, id)
	err := i.commitLocked(ctx)
	var l *UserLink
	if err != nil {
		if had {
			i.doc.Nodes[id] = prev
		}
	} else {
		l = i.setLink(id, nil)
	}
	i.mu.Unlock()
	if err == nil && l != nil {
		l.Close()
	}
	return err
}

// UserLink returns the running user link with an id, or nil.
func (i *Instance) UserLink(id string) *UserLink {
	i.linkMu.Lock()
	defer i.linkMu.Unlock()
	return i.userLinks[id]
}

// setLink puts a user link in place, or removes it when l is nil, and returns the one before.
func (i *Instance) setLink(id string, l *UserLink) *UserLink {
	i.linkMu.Lock()
	defer i.linkMu.Unlock()
	old := i.userLinks[id]
	if l == nil {
		delete(i.userLinks, id)
	} else {
		i.userLinks[id] = l
	}
	return old
}

// credentialSource is the hub's lookup of a login mount's source: the user link of that ID, at the time the hub
// asks, so a link added again serves the next token. The links have a lock of their own because the hub asks while
// it validates a commit, which runs under the instance's lock.
func (i *Instance) credentialSource(name string) (client.TokenSource, bool) {
	id, ok := strings.CutPrefix(name, "user-link.")
	if !ok || i.UserLink(id) == nil {
		return nil, false
	}
	return client.TokenFunc(func(ctx context.Context, force bool) (string, error) {
		l := i.UserLink(id)
		if l == nil {
			return "", fmt.Errorf("credential source %q is not available", name)
		}
		return l.Token(ctx, force)
	}), true
}

// watchNodes follows the local hub's node events and hands each to the user link of its node. A watch the hub ends
// (a lagging watcher) is opened again.
func (i *Instance) watchNodes(ctx context.Context) {
	for attempt := 0; ctx.Err() == nil; attempt++ {
		w, err := i.adminCli.Watch(ctx)
		if err == nil {
			attempt = 0
			for {
				ev, err := w.Next(ctx)
				if err != nil {
					break
				}
				if ev.Node != nil {
					i.nodeEvent(ev.Node)
				}
			}
			w.Close()
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(client.Backoff(attempt)):
		}
	}
}

func (i *Instance) nodeEvent(ev *admin.NodeEvent) {
	i.mu.Lock()
	if ev.State == admin.Removed {
		delete(i.nodeStates, ev.Node)
	} else {
		i.nodeStates[ev.Node] = *ev
	}
	i.mu.Unlock()
	l := i.UserLink(ev.Node)
	if l != nil {
		l.nodeEvent(ev)
	}
}
