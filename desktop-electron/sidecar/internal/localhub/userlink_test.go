package localhub

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/admin"
	"github.com/aiviarium/sparrow/go/adminiface"
	"github.com/aiviarium/sparrow/go/cbor"
	"github.com/aiviarium/sparrow/go/client"
	"github.com/aiviarium/sparrow/go/hub"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/schema"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/transport/webtransport"
	"github.com/aiviarium/sparrow/go/web"
	"github.com/aiviarium/sparrow/go/websign"
	"github.com/aiviarium/sparrow/go/wire"
)

// remoteHub is a hub with the web profile over HTTPS and an "echo" node, reached by user tokens only: no link
// credential for this computer exists on it.
type remoteHub struct {
	origin  string // https://127.0.0.1:<port>
	pin     []byte // its certificate's SPKI pin, since no CA signs it
	userTok string
	closers []func()
	// With claim: the echo facet implements an interface whose document only the echo node holds.
	ifaceHash []byte
	// The echo facet's signed web module, served by the remote hub alone.
	modBytes []byte
	modHash  []byte
	rootKey  ed25519.PublicKey
	modAuth  atomic.Value // the Authorization header of the last module request
	stopHTTP func()
	// The key exchange of every TLS and QUIC handshake the hub completed.
	gmu    sync.Mutex
	groups []tls.CurveID
}

// recordGroup is a tls.Config's VerifyConnection: it notes the key exchange and accepts.
func (r *remoteHub) recordGroup(cs tls.ConnectionState) error {
	r.gmu.Lock()
	r.groups = append(r.groups, cs.CurveID)
	r.gmu.Unlock()
	return nil
}

// negotiated is the key exchanges the hub has seen.
func (r *remoteHub) negotiated() []tls.CurveID {
	r.gmu.Lock()
	defer r.gmu.Unlock()
	return append([]tls.CurveID(nil), r.groups...)
}

func (r *remoteHub) close() {
	for i := len(r.closers) - 1; i >= 0; i-- {
		r.closers[i]()
	}
}

func startRemoteHub(t *testing.T, ctx context.Context, sessionLifetime time.Duration) *remoteHub {
	t.Helper()
	return startRemoteHubWith(t, ctx, sessionLifetime, false)
}

func startRemoteHubWith(t *testing.T, ctx context.Context, sessionLifetime time.Duration, claim bool) *remoteHub {
	t.Helper()
	r := &remoteHub{userTok: "alice-token"}
	cert, certHash, err := webtransport.SelfSigned("127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	leaf, _ := x509.ParseCertificate(cert.Certificate[0])
	r.pin = hub.PinFor(leaf)
	udp, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	wtURL := fmt.Sprintf("https://127.0.0.1:%d/sparrow/wt", udp.LocalAddr().(*net.UDPAddr).Port)
	httpLn, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, VerifyConnection: r.recordGroup})
	if err != nil {
		t.Fatal(err)
	}
	r.origin = "https://" + httpLn.Addr().String()
	seed := make([]byte, 32)
	_, _ = rand.Read(seed)
	tickets := &web.Tickets{Secret: web.TicketSecret(seed), Audience: wtURL, Lifetime: 60 * time.Second}
	store, err := admin.OpenStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	h, err := hub.New(hub.Options{
		Store:          store,
		Bootstrap:      []hub.Credential{{Token: "remote-admin", Principal: "user:admin"}},
		Web:            true,
		Authenticate:   hub.TicketAuth(tickets),
		ConnectTimeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	r.closers = append(r.closers, func() { h.Close(time.Second) })

	// The echo facet's web module, signed by a root key the local hub trusts.
	modsDir := t.TempDir()
	r.modBytes = []byte("export default function register() { return 'echo-ui'; }\n")
	r.modHash = websign.FileHash(r.modBytes)
	if err := os.WriteFile(filepath.Join(modsDir, "echo.js"), r.modBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	r.rootKey = pub
	mod := websign.Module{
		ID: "echo.ui", Version: "1.0.0", Hash: r.modHash,
		Fields: map[string]cbor.Raw{
			"id":      cbor.AppendText(nil, "echo.ui"),
			"version": cbor.AppendText(nil, "1.0.0"),
			"hash":    cbor.AppendBytes(nil, r.modHash),
			"url":     cbor.AppendText(nil, web.FileName(r.modHash, "js")),
			"deps":    cbor.AppendArrayHead(nil, 0),
			"hostApi": cbor.AppendText(nil, "^3.1"),
		},
	}
	if err := websign.SignModule(&mod, priv); err != nil {
		t.Fatal(err)
	}
	modEnc, err := mod.Encode()
	if err != nil {
		t.Fatal(err)
	}

	webSrv, err := web.NewServer(web.ServerOptions{
		Tickets:        tickets,
		Host:           h,
		AllowedOrigins: []string{"*"},
		MinHostAPI:     "3.0.0",
		Endpoints:      web.Endpoints{WebTransport: wtURL},
		CertHashes:     [][]byte{certHash},
		Modules:        &web.ModuleDir{Dir: modsDir},
		Auth: &web.StaticTokens{
			SessionLifetime: sessionLifetime,
			Tokens:          []web.StaticToken{{Token: r.userTok, Principal: "user:alice"}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	wtSrv := webtransport.NewServer(webtransport.ServerOptions{
		TLSConfig:   &tls.Config{Certificates: []tls.Certificate{cert}, VerifyConnection: r.recordGroup},
		CheckOrigin: func(*http.Request) bool { return true },
	})
	wtMux := http.NewServeMux()
	wtMux.Handle("/sparrow/wt", h.WebTransportHandler(wtSrv))
	wtSrv.WT.H3.Handler = wtMux
	go func() { _ = wtSrv.Serve(udp) }()
	r.closers = append(r.closers, func() { _ = wtSrv.Close() })
	httpMux := http.NewServeMux()
	webSrv.Mount(httpMux)
	httpSrv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			if strings.HasPrefix(req.URL.Path, "/sparrow/mods/") {
				r.modAuth.Store(req.Header.Get("Authorization"))
			}
			httpMux.ServeHTTP(w, req)
		}),
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() { _ = httpSrv.Serve(httpLn) }()
	r.stopHTTP = func() { _ = httpSrv.Close() }
	r.closers = append(r.closers, r.stopHTTP)

	adminNode := nd.New(nd.Options{Auth: &wire.Auth{Scheme: "bearer", Credentials: cbor.AppendText(nil, "remote-admin")}})
	if err := adminNode.Dial(ctx, wtURL, nd.DialOptions{CertHashes: [][]byte{certHash}}); err != nil {
		t.Fatal(err)
	}
	r.closers = append(r.closers, adminNode.Close)
	adminCli, err := admin.NewClient(adminNode.Session(), adminiface.Name)
	if err != nil {
		t.Fatal(err)
	}
	if err := adminCli.SetSecret(ctx, "echo-cred", []byte("echo-secret")); err != nil {
		t.Fatal(err)
	}
	doc := &admin.Config{
		Nodes:  map[string]*admin.NodeConfig{"echo": {Link: admin.DialIn("echo-cred")}},
		Grants: []admin.Grant{{Principal: "user:alice", Target: "*", Level: admin.LevelManage}},
	}
	if _, err := adminCli.Commit(ctx, 0, doc, 0); err != nil {
		t.Fatal(err)
	}
	fb := nd.NewFacet("echo", "1.0.0")
	fb.Service("Echo").Method("ping", nd.String, nd.String, func(ctx context.Context, c *session.ServerCall) (any, error) {
		in, _ := c.Input()
		p, _ := c.Principal()
		return p + ":" + in.(string), nil
	})
	fb.Service("Echo").Method("guarded", nd.String, nd.String, func(ctx context.Context, c *session.ServerCall) (any, error) {
		in, _ := c.Input()
		return "managed:" + in.(string), nil
	}, nd.Annotate(adminiface.LevelAnnotation, cbor.AppendText(nil, "manage")))
	ef := fb.MustBuild()
	ef.Def.Annotations["web.modules"] = append(cbor.AppendArrayHead(nil, 1), modEnc...)
	var docs []*schema.Interface
	if claim {
		// The node brings the document in-band; neither hub holds it otherwise.
		iface := &schema.Interface{Name: "acme.echo", Version: "1.0.0", Types: ef.Def.Types, Services: ef.Def.Services, Sigils: ef.Def.Sigils}
		if r.ifaceHash, err = iface.Hash(); err != nil {
			t.Fatal(err)
		}
		ef.Def.Implements = r.ifaceHash
		docs = []*schema.Interface{iface}
	}
	echo := nd.New(nd.Options{ID: "echo", Auth: &wire.Auth{Scheme: "link", Credentials: cbor.AppendText(nil, "echo-secret")}, Interfaces: docs})
	if _, err := echo.Add(ctx, ef); err != nil {
		t.Fatal(err)
	}
	if err := echo.Dial(ctx, wtURL, nd.DialOptions{CertHashes: [][]byte{certHash}}); err != nil {
		t.Fatal(err)
	}
	r.closers = append(r.closers, echo.Close)
	return r
}

func localClient(t *testing.T, ctx context.Context, inst *Instance) *nd.Node {
	t.Helper()
	cli := nd.New(nd.Options{Auth: &wire.Auth{Scheme: "bearer", Credentials: cbor.AppendText(nil, inst.Info.Token)}})
	if err := cli.Dial(ctx, inst.Info.WebSocket, nd.DialOptions{}); err != nil {
		t.Fatal(err)
	}
	return cli
}

func waitFacet(t *testing.T, cli *nd.Node, name string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if cli.Session().PeerFacet(name) != nil {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("facet %s did not appear on the local hub", name)
}

// linkTo adds a user link to the remote hub on a new local hub.
func linkTo(t *testing.T, ctx context.Context, r *remoteHub, cfg UserLinkConfig) (*Instance, *UserLink) {
	t.Helper()
	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(inst.Close)
	cfg.ID, cfg.BaseURL, cfg.Pin = "acme", r.origin, r.pin
	l, err := inst.AddUserLink(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	return inst, l
}

func waitLinkState(t *testing.T, l *UserLink, want string) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) && l.State() != want {
		time.Sleep(25 * time.Millisecond)
	}
	if l.State() != want {
		t.Fatalf("state %q, want %q", l.State(), want)
	}
}

func TestUserLinkCallsRemoteAsTheUser(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var states []string
	var mu sync.Mutex
	inst, link := linkTo(t, ctx, remote, UserLinkConfig{
		Token:   func(context.Context, bool) (string, error) { return remote.userTok, nil },
		OnState: func(s string, _ error) { mu.Lock(); states = append(states, s); mu.Unlock() },
	})
	if inst.UserLink("acme") != link {
		t.Fatal("UserLink lookup")
	}
	// The remote hub is a login mount of the local hub's document, with no secret and no peer flag.
	inst.mu.Lock()
	nc := inst.doc.Nodes["acme"]
	inst.mu.Unlock()
	if nc == nil || nc.Link.Mount == nil || nc.Link.Mount.Login == nil || nc.Peer != nil ||
		nc.Link.Mount.Login.Origin != remote.origin || nc.Link.Mount.Login.Source != "user-link.acme" {
		t.Fatalf("node config %+v", nc)
	}

	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")
	res, err := cli.Call(ctx, "acme/echo", "ping", "hi")
	if err != nil {
		t.Fatal(err)
	}
	// The remote hub saw the user, not a peer.
	if res != "user:alice:hi" {
		t.Fatalf("acme/echo.ping = %v", res)
	}
	// A method the facet marks "manage" goes through too: the person at this computer manages its hub, and the
	// remote hub checks the user's own rights.
	if res, err := cli.Call(ctx, "acme/echo", "guarded", "x"); err != nil || res != "managed:x" {
		t.Fatalf("acme/echo.guarded = %v, %v", res, err)
	}
	waitLinkState(t, link, UserLinkConnected)
	if tr := link.Transport(); tr != "WebTransport" {
		t.Fatalf("transport %q", tr)
	}

	if err := inst.RemoveUserLink(ctx, "acme"); err != nil {
		t.Fatal(err)
	}
	if inst.UserLink("acme") != nil {
		t.Fatal("the link is still registered")
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && cli.Session().PeerFacet("acme/echo") != nil {
		time.Sleep(25 * time.Millisecond)
	}
	if cli.Session().PeerFacet("acme/echo") != nil {
		t.Fatal("acme/echo still listed after RemoveUserLink")
	}
	mu.Lock()
	defer mu.Unlock()
	if len(states) < 2 || states[0] != UserLinkConnecting || states[1] != UserLinkConnected {
		t.Fatalf("states %v", states)
	}
}

// The local hub serves the web module of a mounted facet, fetched from the remote hub with the user's token, and
// keeps it on disk for a reload while the remote hub is down.
func TestUserLinkServesMountedModules(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()
	inst, err := Start(ctx, Config{RootKeys: []string{hex.EncodeToString(remote.rootKey)}})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	if _, err := inst.AddUserLink(ctx, UserLinkConfig{
		ID: "acme", BaseURL: remote.origin, Pin: remote.pin,
		Token: func(context.Context, bool) (string, error) { return remote.userTok, nil },
	}); err != nil {
		t.Fatal(err)
	}
	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")

	fetch := func() (int, []byte) {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, inst.Info.BaseURL+web.FileName(remote.modHash, "js"), nil)
		req.Header.Set("Authorization", "Bearer "+inst.Info.Token)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, b
	}
	if code, b := fetch(); code != http.StatusOK || !bytes.Equal(b, remote.modBytes) {
		t.Fatalf("module: %d %q", code, b)
	}
	if got, _ := remote.modAuth.Load().(string); got != "Bearer "+remote.userTok {
		t.Fatalf("the remote hub was asked with %q", got)
	}
	remote.stopHTTP()
	if code, b := fetch(); code != http.StatusOK || !bytes.Equal(b, remote.modBytes) {
		t.Fatalf("module with the remote hub down: %d %q", code, b)
	}
}

// A link that fails to be added does not stay registered and reports no state.
func TestAddUserLinkFailureDoesNotHang(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	for n := range 20 {
		var reported atomic.Int32
		failed, stop := context.WithCancel(ctx)
		stop() // the commit fails
		done := make(chan error, 1)
		go func() {
			_, err := inst.AddUserLink(failed, UserLinkConfig{
				ID:      "acme",
				BaseURL: "https://127.0.0.1:1",
				Token:   func(context.Context, bool) (string, error) { return "alice-token", nil },
				OnState: func(string, error) { reported.Add(1); _ = inst.UserLink("acme") },
			})
			done <- err
		}()
		select {
		case err := <-done:
			if err == nil {
				t.Fatalf("attempt %d: AddUserLink succeeded with a canceled context", n)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("attempt %d: AddUserLink hangs after a failure", n)
		}
		if got := reported.Load(); got != 0 {
			t.Fatalf("attempt %d: a link that was never added reported %d states", n, got)
		}
		if inst.UserLink("acme") != nil {
			t.Fatalf("attempt %d: the failed link is registered", n)
		}
	}
}

// A login mount takes an https origin only, as Sparrow's hub document requires.
func TestUserLinkNeedsAnHTTPSOrigin(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	for _, base := range []string{"http://127.0.0.1:8080", "https://hub.example.com/path", "hub.example.com"} {
		if _, err := inst.AddUserLink(ctx, UserLinkConfig{
			ID: "acme", BaseURL: base,
			Token: func(context.Context, bool) (string, error) { return "t", nil },
		}); err == nil {
			t.Fatalf("%s was taken", base)
		}
	}
	if _, err := inst.AddUserLink(ctx, UserLinkConfig{
		ID: "acme", BaseURL: "https://hub.example.com/",
		Token: func(context.Context, bool) (string, error) { return "t", nil },
	}); err != nil {
		t.Fatalf("an origin with a trailing slash: %v", err)
	}
}

func TestUserLinkRenewsRefusedToken(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var forced atomic.Int32
	_, l := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(_ context.Context, force bool) (string, error) {
			if force {
				forced.Add(1)
				return remote.userTok, nil // the refresh token gave a good one
			}
			return "expired-token", nil
		},
	})
	waitLinkState(t, l, UserLinkConnected)
	if forced.Load() != 1 {
		t.Fatalf("%d forced renewals", forced.Load())
	}
}

func TestUserLinkSignedOutUntilReauthorized(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var good atomic.Bool
	var asked atomic.Int32
	signedOut := make(chan error, 4)
	_, l := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(context.Context, bool) (string, error) {
			asked.Add(1)
			if good.Load() {
				return remote.userTok, nil
			}
			return "", fmt.Errorf("the sign-in has ended: %w", client.ErrSignedOut)
		},
		OnState: func(s string, err error) {
			if s == UserLinkSignedOut {
				signedOut <- err
			}
		},
	})
	select {
	case err := <-signedOut:
		if !errors.Is(err, ErrUserLinkAuth) {
			t.Fatalf("signed out with %v", err)
		}
	case <-ctx.Done():
		t.Fatal("never signed out")
	}
	// Signed out, the link answers the hub's redials itself rather than asking the app again.
	n := asked.Load()
	l.inst.Hub.Redial("acme")
	time.Sleep(200 * time.Millisecond)
	if asked.Load() != n {
		t.Fatalf("the app was asked for a token %d more times while signed out", asked.Load()-n)
	}
	good.Store(true)
	l.Reauthorize()
	waitLinkState(t, l, UserLinkConnected)
}

// waitState waits until the link reports state, from a channel OnState feeds.
func waitState(t *testing.T, ctx context.Context, states <-chan string, want string) {
	t.Helper()
	for {
		select {
		case s := <-states:
			if s == want {
				return
			}
		case <-ctx.Done():
			t.Fatalf("the link never reported %q", want)
		}
	}
}

// A token source that fails for a reason that is not the end of the sign-in (the identity provider is down, this
// computer is offline) leaves the link signed in: it goes offline, and connects when the source works again.
func TestUserLinkTransientTokenFailureStaysSignedIn(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var failing atomic.Bool
	failing.Store(true)
	var seen sync.Map // states reported, to see that signed-out never was
	states := make(chan string, 64)
	_, l := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(context.Context, bool) (string, error) {
			if failing.Load() {
				return "", &net.OpError{Op: "dial", Err: errors.New("network is unreachable")}
			}
			return remote.userTok, nil
		},
		OnState: func(s string, _ error) { seen.Store(s, true); states <- s },
	})
	waitState(t, ctx, states, UserLinkOffline)
	// A second failure, as after a longer outage, and still not signed out.
	l.Reauthorize()
	time.Sleep(50 * time.Millisecond)
	failing.Store(false)
	l.Reauthorize()
	waitState(t, ctx, states, UserLinkConnected)
	if _, out := seen.Load(UserLinkSignedOut); out {
		t.Fatal("a transient failure signed the link out")
	}
}

// A token request that never answers is cut off, and the link retries rather than hanging.
func TestUserLinkTokenRequestHasADeadline(t *testing.T) {
	old := tokenTimeout
	tokenTimeout = 100 * time.Millisecond
	// Restored after the local hub has closed, which the cleanup of linkTo does.
	t.Cleanup(func() { tokenTimeout = old })
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var hang atomic.Bool
	hang.Store(true)
	states := make(chan string, 64)
	var gotErr atomic.Value
	_, l := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(ctx context.Context, _ bool) (string, error) {
			if hang.Load() {
				<-ctx.Done()
				return "", ctx.Err()
			}
			return remote.userTok, nil
		},
		OnState: func(s string, err error) {
			if s == UserLinkOffline && err != nil {
				gotErr.Store(err)
			}
			states <- s
		},
	})
	waitState(t, ctx, states, UserLinkOffline)
	if err, _ := gotErr.Load().(error); err == nil || !strings.Contains(err.Error(), "fetching the token") {
		t.Fatalf("offline with %v, want the token deadline", err)
	}
	hang.Store(false)
	l.Reauthorize()
	waitState(t, ctx, states, UserLinkConnected)
}

func TestUserLinkRefreshesTicketBeforeExpiry(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	// Sessions last 7 s; the mount refreshes at 4/5 of that (minimum 5 s), so a call after 9 s needs a refresh.
	remote := startRemoteHub(t, ctx, 7*time.Second)
	defer remote.close()
	var tokens atomic.Int32
	inst, _ := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(context.Context, bool) (string, error) { tokens.Add(1); return remote.userTok, nil },
	})
	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")
	time.Sleep(9 * time.Second)
	res, err := cli.Call(ctx, "acme/echo", "ping", "later")
	if err != nil || !strings.HasSuffix(fmt.Sprint(res), ":later") {
		t.Fatalf("after the session lifetime: %v, %v", res, err)
	}
	if tokens.Load() < 2 {
		t.Fatalf("token asked %d times; expected a refresh", tokens.Load())
	}
}

// Signing in again links the same hub again: the new link takes over the mount, says how it is, and serves its
// tokens. Nothing is left in the hub's secrets.
func TestUserLinkCanBeAddedAgain(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	var asked [3]atomic.Int32
	add := func(n int) *UserLink {
		t.Helper()
		l, err := inst.AddUserLink(ctx, UserLinkConfig{
			ID: "acme", BaseURL: remote.origin, Pin: remote.pin,
			Token: func(context.Context, bool) (string, error) { asked[n].Add(1); return remote.userTok, nil },
		})
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	first := add(0)
	waitLinkState(t, first, UserLinkConnected)
	second := add(1) // signed in again without signing out
	waitLinkState(t, second, UserLinkConnected)
	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")
	if err := inst.RemoveUserLink(ctx, "acme"); err != nil {
		t.Fatal(err)
	}
	third := add(2)
	waitLinkState(t, third, UserLinkConnected)
	if asked[2].Load() == 0 {
		t.Fatal("the link added last served no token")
	}
	names, err := inst.adminCli.ListSecrets(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if strings.Contains(n, "link") {
			t.Fatalf("secret %q", n)
		}
	}
}

// A remote facet's claim to an interface reaches the page through the user link, though neither hub had its
// document beforehand: the remote node brings it in-band, and the local hub fetches it from the remote hub.
func TestUserLinkKeepsInterfaceClaims(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHubWith(t, ctx, time.Hour, true)
	defer remote.close()
	inst, _ := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(context.Context, bool) (string, error) { return remote.userTok, nil },
	})
	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")
	if got := cli.Session().PeerFacet("acme/echo").Implements; !bytes.Equal(got, remote.ifaceHash) {
		t.Fatalf("acme/echo implements %x, want %x", got, remote.ifaceHash)
	}
	if res, err := cli.Call(ctx, "acme/echo", "ping", "hi"); err != nil || res != "user:alice:hi" {
		t.Fatalf("acme/echo.ping = %v, %v", res, err)
	}
}

// The user link to a remote hub negotiates the hybrid key exchange X25519MLKEM768 on every handshake it makes:
// the sign-in at /sparrow/connect over HTTPS and the session after it (mono#153).
func TestUserLinkKeyExchangeIsHybrid(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()
	inst, _ := linkTo(t, ctx, remote, UserLinkConfig{
		Token: func(context.Context, bool) (string, error) { return remote.userTok, nil },
	})
	cli := localClient(t, ctx, inst)
	defer cli.Close()
	waitFacet(t, cli, "acme/echo")

	got := remote.negotiated()
	if len(got) < 2 {
		t.Fatalf("the remote hub saw %d handshakes, want the sign-in's and the session's", len(got))
	}
	for i, g := range got {
		if g != tls.X25519MLKEM768 {
			t.Errorf("handshake %d negotiated %v, want %v", i, g, tls.X25519MLKEM768)
		}
	}
}
