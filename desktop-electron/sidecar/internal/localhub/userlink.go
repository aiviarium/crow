package localhub

// A user link brings a remote hub into the local hub as the signed-in user. Hub-to-hub links need a link credential
// that only a hub admin can register, so the user link sits in between: an ordinary web client towards the remote hub
// (which sees the user's own permissions), and a pinned loopback peer towards the local hub. Calls are relayed byte
// for byte. It works one way: the remote hub cannot call into this computer.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"fmt"
	"github.com/aiviarium/sparrow/go/client"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/admin"
	"github.com/aiviarium/sparrow/go/cbor"
	"github.com/aiviarium/sparrow/go/names"
	"github.com/aiviarium/sparrow/go/schema"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/status"
	"github.com/aiviarium/sparrow/go/transport/websocket"
	"github.com/aiviarium/sparrow/go/transport/webtransport"
	"github.com/aiviarium/sparrow/go/web"
	"github.com/aiviarium/sparrow/go/wire"
)

// User link states reported through UserLinkConfig.OnState.
const (
	UserLinkConnecting = "connecting"
	UserLinkConnected  = "connected"
	UserLinkOffline    = "offline"    // the remote hub cannot be reached; retried with backoff
	UserLinkSignedOut  = "signed-out" // the remote hub refused the token and no fresh one came; waits for Reauthorize
)

// ErrUserLinkAuth wraps a refusal by the remote hub of the user's token.
var ErrUserLinkAuth = errors.New("the hub refused the sign-in")

// UserLinkConfig configures a user link.
type UserLinkConfig struct {
	// ID is the local name; the remote facets appear as "<ID>/<facet>".
	ID string
	// BaseURL is the remote hub's web origin, e.g. "https://hub.example.com".
	BaseURL string
	// Token returns the access token to present. force asks for a new one because the hub refused the last.
	Token func(ctx context.Context, force bool) (string, error)
	// OnState reports state changes (UserLink* constants), with the error that caused them if any.
	OnState func(state string, err error)
	// HTTPClient is used for the web endpoints; nil uses a client with a timeout.
	HTTPClient *http.Client
	Logger     *slog.Logger
	// Interfaces are the hashes of the interface documents the local hub holds. A remote facet's claim to one of
	// them is passed on, so the page sees which facets implement it; other claims are dropped, as the local hub
	// would refuse them. AddUserLink fills it in.
	Interfaces map[string]bool
}

// UserLink is a running user link.
type UserLink struct {
	cfg    UserLinkConfig
	log    *slog.Logger
	ctx    context.Context
	cancel context.CancelFunc
	http   *http.Client

	ln   net.Listener
	srv  *http.Server
	url  string // wss://127.0.0.1:<port>/
	pin  []byte // SPKI SHA-256 of the loopback certificate
	cred string // the link credential the local hub presents

	kick      chan struct{}
	done      chan struct{} // closed when the link has stopped
	startOnce sync.Once     // the first of start and Close decides whether runUp ever runs

	mu       sync.Mutex
	state    string
	endpoint string // the remote hub's endpoint the session uses, while connected
	token    string
	up       *session.Session
	down     *session.Session
	sc       *schema.Schema    // the schema offered to the local hub
	ids      map[string]uint64 // "<name>@<major>" -> downstream facet ID, stable for the link's life
	names    map[uint64]string // downstream facet ID -> facet name
	nextID   uint64
	files    map[string]string // the remote schema's files: hash -> extension
	ready    chan struct{}     // closed once the first remote schema is known
	readyOne sync.Once
}

// StartUserLink starts the loopback endpoint and the connection to the remote hub.
func StartUserLink(cfg UserLinkConfig) (*UserLink, error) {
	l, err := newUserLink(cfg)
	if err != nil {
		return nil, err
	}
	l.start()
	return l, nil
}

// newUserLink makes the loopback endpoint and its credential, which the local hub's config needs, but does not
// connect to the remote hub yet: its OnState may call back into the Instance, so the caller starts it once it holds
// no lock that the callback takes (AddUserLink).
func newUserLink(cfg UserLinkConfig) (*UserLink, error) {
	if cfg.ID == "" || cfg.BaseURL == "" || cfg.Token == nil {
		return nil, errors.New("localhub: user link needs an id, a base url and a token source")
	}
	if !names.IsNodeID(cfg.ID) {
		return nil, fmt.Errorf("localhub: user link id %q is not a valid node id", cfg.ID)
	}
	cert, _, err := webtransport.SelfSigned("127.0.0.1")
	if err != nil {
		return nil, err
	}
	leaf, err := x509.ParseCertificate(cert.Certificate[0])
	if err != nil {
		return nil, err
	}
	pin := sha256.Sum256(leaf.RawSubjectPublicKeyInfo)
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12})
	if err != nil {
		return nil, err
	}
	credBytes := make([]byte, 24)
	_, _ = rand.Read(credBytes)

	ctx, cancel := context.WithCancel(context.Background())
	l := &UserLink{
		cfg:    cfg,
		log:    cfg.Logger,
		ctx:    ctx,
		cancel: cancel,
		http:   cfg.HTTPClient,
		ln:     ln,
		url:    "wss://" + ln.Addr().String() + "/",
		pin:    pin[:],
		cred:   hex.EncodeToString(credBytes),
		kick:   make(chan struct{}, 1),
		done:   make(chan struct{}),
		ids:    map[string]uint64{},
		names:  map[uint64]string{},
		nextID: 16, // facet IDs 0 and 2-15 are reserved
		ready:  make(chan struct{}),
		sc:     emptySchema(),
	}
	if l.log == nil {
		l.log = slog.Default()
	}
	if l.http == nil {
		l.http = &http.Client{Timeout: 20 * time.Second}
	}
	l.srv = &http.Server{Handler: http.HandlerFunc(l.serveDown), ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = l.srv.Serve(ln) }()
	return l, nil
}

// start connects to the remote hub. A link that is closed before it starts never does.
func (l *UserLink) start() {
	l.startOnce.Do(func() { go l.runUp() })
}

// URL is the loopback endpoint the local hub dials.
func (l *UserLink) URL() string { return l.url }

// Pin is the SPKI pin of the loopback endpoint.
func (l *UserLink) Pin() []byte { return append([]byte(nil), l.pin...) }

// Credential is the link credential the local hub must present.
func (l *UserLink) Credential() string { return l.cred }

// Transport is how the link reaches the remote hub while connected: "WebTransport" or "WebSocket", else "". The local
// hub always reaches the link itself over its loopback WebSocket.
func (l *UserLink) Transport() string {
	l.mu.Lock()
	ep := l.endpoint
	l.mu.Unlock()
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

// FileExt is the extension the remote hub's schema gives the file with this hash, if the schema lists it.
func (l *UserLink) FileExt(hash []byte) (string, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	ext, ok := l.files[string(hash)]
	return ext, ok && ext != ""
}

// AuthHeader is the Authorization value for fetching the remote hub's web modules, from the current token.
func (l *UserLink) AuthHeader() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.token == "" {
		return ""
	}
	return "Bearer " + l.token
}

// Reauthorize reconnects now, after the token source has a new token (for example after signing in again).
func (l *UserLink) Reauthorize() {
	select {
	case l.kick <- struct{}{}:
	default:
	}
}

// Close stops the link.
func (l *UserLink) Close() {
	l.cancel()
	_ = l.srv.Close()
	l.mu.Lock()
	up, down := l.up, l.down
	l.mu.Unlock()
	if up != nil {
		up.Close(status.GoingAway, "user link closed")
	}
	if down != nil {
		down.Close(status.GoingAway, "user link closed")
	}
	// A link that never started has no runUp to wait for.
	l.startOnce.Do(func() { close(l.done) })
	<-l.done
}

func emptySchema() *schema.Schema {
	return &schema.Schema{Format: schema.Format, Name: "sparrow-user-link", Version: "1", Facets: []schema.Facet{}, Annotations: schema.Annotations{}}
}

func (l *UserLink) setState(s string, err error) {
	l.mu.Lock()
	changed := l.state != s
	l.state = s
	l.mu.Unlock()
	if changed {
		if err != nil {
			l.log.Info("user link", "id", l.cfg.ID, "state", s, "err", err)
		} else if t := l.Transport(); t != "" {
			l.log.Info("user link", "id", l.cfg.ID, "state", s, "over", t)
		} else {
			l.log.Info("user link", "id", l.cfg.ID, "state", s)
		}
		if l.cfg.OnState != nil {
			l.cfg.OnState(s, err)
		}
	}
}

// ----- remote side -----

func (l *UserLink) runUp() {
	defer close(l.done)
	attempt := 0
	force := false
	for l.ctx.Err() == nil {
		l.setState(UserLinkConnecting, nil)
		connected, err := l.connectUp(force)
		if l.ctx.Err() != nil {
			return
		}
		if connected {
			attempt = 0
		}
		if errors.Is(err, ErrUserLinkAuth) {
			if !force {
				force = true // one more try with a token the source must renew
				continue
			}
			force = false
			l.setState(UserLinkSignedOut, err)
			select {
			case <-l.ctx.Done():
				return
			case <-l.kick:
			}
			continue
		}
		force = false
		l.setState(UserLinkOffline, err)
		wait := client.Backoff(attempt)
		attempt++
		t := time.NewTimer(wait)
		select {
		case <-l.ctx.Done():
			t.Stop()
			return
		case <-l.kick:
			t.Stop()
		case <-t.C:
		}
	}
}

// How long the link waits for what it asks of others, so that a stuck token request or a half-open connection to
// the remote hub fails, and is retried with backoff, rather than wedging the link.
var (
	tokenTimeout   = 30 * time.Second
	welcomeTimeout = 20 * time.Second
)

// tokens is the link's token source; it remembers the token for AuthHeader. Only a token source that says the
// sign-in is over (client.IsAuth: signed out, or refused for good) is an auth error. Any other failure, such as
// the identity provider or this computer's network being down, leaves the link signed in and offline, retried.
func (l *UserLink) tokens() client.TokenSource {
	return client.TokenFunc(func(ctx context.Context, force bool) (string, error) {
		ctx, cancel := context.WithTimeout(ctx, tokenTimeout)
		defer cancel()
		tok, err := l.cfg.Token(ctx, force)
		if err != nil {
			if client.IsAuth(err) {
				return "", fmt.Errorf("%w: %v", ErrUserLinkAuth, err)
			}
			return "", fmt.Errorf("fetching the token: %w", err)
		}
		l.mu.Lock()
		l.token = tok
		l.mu.Unlock()
		return tok, nil
	})
}

// connectUp runs one session with the remote hub until it ends. connected reports whether it got that far.
// client.Connect keeps the session's sign-in fresh, renewing the token before the hub's end.
func (l *UserLink) connectUp(force bool) (connected bool, err error) {
	ctx := l.ctx
	src := l.tokens()
	if force {
		if _, err := src.Token(ctx, true); err != nil {
			return false, err
		}
	}
	cctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	c, err := client.Connect(cctx, client.Options{
		Base: l.cfg.BaseURL, Tokens: src, HTTP: l.http, Logger: l.log,
		Client: web.ClientInfo{Name: "crow-desktop-user-link", Version: "1", HostAPI: "3.2.0"},
		Session: session.Config{
			OnPeerSchemaUpdate: func(_ context.Context, s *session.Session, u *session.PeerSchemaUpdate) error {
				l.publish(u.New.Schema())
				return nil
			},
		},
		OnAuthError: func(err error) {
			l.log.Info("user link sign-in refused", "id", l.cfg.ID, "err", err)
		},
		OnRefreshError: func(err error) {
			l.log.Info("user link sign-in refresh failed; retrying", "id", l.cfg.ID, "err", err)
		},
	})
	cancel()
	if err != nil {
		if client.IsAuth(err) {
			return false, fmt.Errorf("%w: %v", ErrUserLinkAuth, err)
		}
		return false, err
	}
	// However the session ends, the connection and the goroutine that keeps its sign-in fresh end with it.
	defer c.Close()
	sess := c.Session
	welcome := time.NewTimer(welcomeTimeout)
	defer welcome.Stop()
	select {
	case <-sess.Welcomed():
	case <-sess.Done():
		return false, upEnd(sess)
	case <-welcome.C:
		return false, errors.New("the hub did not welcome the session")
	case <-ctx.Done():
		return false, ctx.Err()
	}
	l.mu.Lock()
	l.up = sess
	l.endpoint = c.Endpoint
	l.mu.Unlock()
	if st := sess.PeerSchema(); st != nil {
		l.publish(st.Schema())
	}
	l.setState(UserLinkConnected, nil)
	select {
	case <-sess.Done():
	case <-ctx.Done():
		c.Close()
		<-sess.Done()
	}
	l.mu.Lock()
	if l.up == sess {
		l.up = nil
		l.endpoint = ""
	}
	l.mu.Unlock()
	return true, upEnd(sess)
}

// upEnd turns the end of the remote session into an error, marking a refused sign-in.
func upEnd(sess *session.Session) error {
	if ga := sess.GoAwayReceived(); ga != nil && status.Code(ga.Status) == status.Unauthenticated {
		return fmt.Errorf("%w: %s", ErrUserLinkAuth, ga.Reason)
	}
	if err := sess.Err(); err != nil {
		if session.Code(err) == status.Unauthenticated {
			return fmt.Errorf("%w: %v", ErrUserLinkAuth, err)
		}
		return err
	}
	return errors.New("the hub ended the session")
}

// publish offers the remote schema to the local hub: plain-named facets only (imported ones are not re-exported),
// each with a downstream ID that stays the same for its name and major version. A claim to an interface whose
// document the local hub holds stays, so integrations mounted for the interface (parrot.agents) find the facet; the
// local hub checks it again. Other claims go, since the local hub would refuse the schema over them.
func (l *UserLink) publish(remote *schema.Schema) {
	// The remote hub serves a module or asset only under the extension its schema names, so keep what the schema
	// says for the module store to ask for.
	entries, _ := web.SchemaEntries(remote)
	files := map[string]string{}
	for _, f := range web.Files(entries) {
		files[string(f.Hash)] = f.Ext
	}
	l.mu.Lock()
	l.files = files
	l.mu.Unlock()
	sc := emptySchema()
	l.mu.Lock()
	for i := range remote.Facets {
		f := remote.Facets[i].Clone()
		if strings.Contains(f.Name, "/") || !names.IsNodeID(f.Name) {
			continue
		}
		if !l.cfg.Interfaces[string(f.Implements)] {
			f.Implements = nil
		}
		if web.CheckFacet(f) != nil {
			continue
		}
		key := f.Name + "@" + schema.Major(f.Version)
		id, ok := l.ids[key]
		if !ok {
			id = l.nextID
			l.nextID++
			l.ids[key] = id
		}
		l.names[id] = f.Name
		f.ID = id
		sc.Facets = append(sc.Facets, *f)
	}
	if err := sc.Validate(); err != nil {
		// Keep offering the last good schema rather than one the local hub would refuse.
		l.mu.Unlock()
		l.log.Warn("user link: remote schema not offered", "id", l.cfg.ID, "err", err)
		return
	}
	l.sc = sc
	down := l.down
	l.mu.Unlock()
	l.readyOne.Do(func() { close(l.ready) })
	if down != nil {
		if _, err := down.UpdateSchema(sc, session.SchemaUpdateOptions{}); err != nil {
			// The local hub redials and gets the new schema in Welcome.
			down.Close(status.SchemaMismatch, "remote schema changed")
		}
	}
}

// ----- local side -----

func (l *UserLink) serveDown(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	// Offer the remote facets right away when the remote hub answers soon; otherwise start empty and update.
	select {
	case <-l.ready:
	case <-time.After(5 * time.Second):
	case <-l.ctx.Done():
		_ = conn.Close(status.GoingAway, "user link closed")
		return
	}
	l.mu.Lock()
	sc := l.sc.Clone()
	l.mu.Unlock()
	sess, err := session.NewServer(l.ctx, conn, session.Config{
		Schema:  sc,
		Handler: rawHandler(l.serveCall),
		Authenticate: func(_ context.Context, hello *wire.Hello) (string, error) {
			if hello.Auth == nil || hello.Auth.Scheme != "link" {
				return "", &session.Error{Code: status.Unauthenticated, Message: "a link credential is required"}
			}
			d := cbor.NewDecoder(hello.Auth.Credentials)
			cred, err := d.Text()
			if err != nil || cred != l.cred {
				return "", &session.Error{Code: status.Unauthenticated, Message: "wrong link credential"}
			}
			return "peer:local", nil
		},
	})
	if err != nil {
		return
	}
	l.mu.Lock()
	old := l.down
	l.down = sess
	l.mu.Unlock()
	if old != nil {
		old.Close(status.GoingAway, "replaced by a new link")
	}
	<-sess.Done()
	l.mu.Lock()
	if l.down == sess {
		l.down = nil
	}
	l.mu.Unlock()
}

// serveCall relays a call from the local hub to the remote hub, as the user.
func (l *UserLink) serveCall(ctx context.Context, c *session.ServerCall) {
	fail := func(code status.Code, msg string) {
		if !c.Notification() {
			_ = c.Fail(&session.Error{Code: code, Message: msg})
		}
	}
	l.mu.Lock()
	name := l.names[c.FacetID()]
	up := l.up
	l.mu.Unlock()
	if name == "" {
		fail(status.Unimplemented, fmt.Sprintf("facet %d is not offered", c.FacetID()))
		return
	}
	if up == nil {
		fail(status.Unavailable, "not connected to "+l.cfg.BaseURL)
		return
	}
	uf := up.PeerFacet(name)
	if uf == nil {
		fail(status.Unimplemented, "the hub no longer offers "+name)
		return
	}
	md := c.Metadata().Clone()
	for _, k := range []uint64{wire.KeyDeadline, wire.KeyCredit, wire.KeyContext, wire.KeyPrincipal} {
		md.Delete(wire.SigilKey(k))
	}
	req := session.ForwardRequest(c, uf.ID, md)
	if c.Notification() {
		_ = up.NotifyRaw(req)
		return
	}
	if deadline, ok := c.Deadline(); ok {
		ms := uint64(time.Until(deadline).Milliseconds())
		if ms == 0 {
			ms = 1
		}
		md.SetDeadline(ms)
	}
	md.SetCredit(c.CallerCredit())
	req.Metadata = md
	out, err := up.OpenRaw(context.WithoutCancel(ctx), req, &session.CallOptions{ManualCredit: true, NoWait: true})
	if err != nil {
		code := session.Code(err)
		if code != status.MessageTooLarge && code != status.ResourceExhausted {
			code = status.Unavailable
		}
		fail(code, "cannot forward the call: "+err.Error())
		return
	}
	_ = session.Relay(ctx, c, out)
}

// ----- local hub wiring -----

// AddUserLink starts a user link and adds it to the local hub as a peer, so the remote facets appear as
// "<cfg.ID>/<facet>" and the remote web modules are fetched with the user's token.
func (i *Instance) AddUserLink(ctx context.Context, cfg UserLinkConfig) (*UserLink, error) {
	if cfg.Interfaces == nil {
		cfg.Interfaces = i.ifaceSet
	}
	l, err := newUserLink(cfg)
	if err != nil {
		return nil, err
	}
	// Secrets are written once: each link stores its credential under a name of its own, and the ones before it
	// are dropped once the config no longer names them.
	secName := fmt.Sprintf("%s.%d", userLinkSecret(cfg.ID), time.Now().UnixNano())
	peerFlag := true
	i.mu.Lock()
	defer i.mu.Unlock()
	if err := i.adminCli.SetSecret(ctx, secName, []byte(l.Credential())); err != nil {
		l.Close()
		return nil, err
	}
	i.doc.Nodes[cfg.ID] = &admin.NodeConfig{
		Link: admin.Dialed(admin.Dial{URL: l.URL(), Pin: l.Pin(), Credential: secName}),
		Peer: &peerFlag,
	}
	base := strings.TrimRight(cfg.BaseURL, "/")
	i.modStore.addPeer(peerWebTarget{id: cfg.ID, baseURL: base, authFn: l.AuthHeader, extFor: l.FileExt, client: &http.Client{Timeout: 15 * time.Second}})
	if err := i.commitLocked(ctx); err != nil {
		delete(i.doc.Nodes, cfg.ID)
		i.modStore.removePeer(cfg.ID)
		_ = i.adminCli.DeleteSecret(ctx, secName)
		l.Close()
		return nil, err
	}
	i.dropUserLinkSecrets(ctx, cfg.ID)
	if i.userLinks == nil {
		i.userLinks = map[string]*UserLink{}
	}
	if old := i.userLinks[cfg.ID]; old != nil {
		go old.Close()
	}
	i.userLinks[cfg.ID] = l
	// Only now does the link reach the remote hub. Its OnState may ask the Instance for the link (which takes
	// i.mu), so on the error paths above, which close the link while holding i.mu, nothing is running that
	// could wait for the lock. Once running, the callbacks wait for the lock and find the link in place.
	l.start()
	return l, nil
}

// userLinkSecret is the name a user link's credential secrets start with.
func userLinkSecret(id string) string { return "user-link-" + id }

// dropUserLinkSecrets deletes the secrets of a user link that the config no longer names; the hub refuses to
// delete one that is still referenced, so the link's current one stays.
func (i *Instance) dropUserLinkSecrets(ctx context.Context, id string) {
	names, err := i.adminCli.ListSecrets(ctx)
	if err != nil {
		return
	}
	base := userLinkSecret(id)
	for _, n := range names {
		if n == base || (strings.HasPrefix(n, base+".") && isDigits(n[len(base)+1:])) {
			_ = i.adminCli.DeleteSecret(ctx, n)
		}
	}
}

func isDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

// RemoveUserLink stops a user link and removes it from the local hub.
func (i *Instance) RemoveUserLink(ctx context.Context, id string) error {
	i.mu.Lock()
	l := i.userLinks[id]
	delete(i.userLinks, id)
	delete(i.doc.Nodes, id)
	i.modStore.removePeer(id)
	err := i.commitLocked(ctx)
	if err == nil {
		// Only now that the config no longer names it: the hub keeps a secret that is still referenced.
		i.dropUserLinkSecrets(ctx, id)
	}
	i.mu.Unlock()
	if l != nil {
		l.Close()
	}
	return err
}

// UserLink returns the running user link with an id, or nil.
func (i *Instance) UserLink(id string) *UserLink {
	i.mu.Lock()
	defer i.mu.Unlock()
	return i.userLinks[id]
}

// rawHandler serves calls without the typed auto-answer of session.HandlerFunc, as relaying needs.
type rawHandler func(ctx context.Context, c *session.ServerCall)

func (f rawHandler) ServeCall(ctx context.Context, c *session.ServerCall) { f(ctx, c) }
