package localhub

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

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
	"github.com/aiviarium/sparrow/go/wire"
)

// remoteHub is a hub with the web profile and an "echo" node, reached by user tokens only: no link credential
// for this computer exists on it.
type remoteHub struct {
	httpBase string
	userTok  string
	closers  []func()
	// With claim: the echo facet implements an interface the remote hub holds the document of.
	ifaceDoc  []byte
	ifaceHash []byte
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
	udp, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	wtURL := fmt.Sprintf("https://127.0.0.1:%d/sparrow/wt", udp.LocalAddr().(*net.UDPAddr).Port)
	httpLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	r.httpBase = "http://" + httpLn.Addr().String()
	_, key, _ := ed25519.GenerateKey(rand.Reader)
	tickets := &web.Tickets{Key: key, Audience: wtURL, Lifetime: 60 * time.Second}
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
	webSrv, err := web.NewServer(web.ServerOptions{
		Tickets:        tickets,
		Host:           h,
		AllowedOrigins: []string{"*"},
		MinHostAPI:     "3.0.0",
		Endpoints:      web.Endpoints{WebTransport: wtURL},
		CertHashes:     [][]byte{certHash},
		Auth: &web.StaticTokens{
			SessionLifetime: sessionLifetime,
			Tokens:          []web.StaticToken{{Token: r.userTok, Principal: "user:alice"}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	wtSrv := webtransport.NewServer(webtransport.ServerOptions{
		TLSConfig:   &tls.Config{Certificates: []tls.Certificate{cert}},
		CheckOrigin: func(*http.Request) bool { return true },
	})
	wtMux := http.NewServeMux()
	wtMux.Handle("/sparrow/wt", h.WebTransportHandler(wtSrv))
	wtSrv.WT.H3.Handler = wtMux
	go func() { _ = wtSrv.Serve(udp) }()
	r.closers = append(r.closers, func() { _ = wtSrv.Close() })
	httpMux := http.NewServeMux()
	webSrv.Mount(httpMux)
	httpSrv := &http.Server{Handler: httpMux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = httpSrv.Serve(httpLn) }()
	r.closers = append(r.closers, func() { _ = httpSrv.Close() })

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
		Nodes: map[string]*admin.NodeConfig{"echo": {Link: admin.DialIn("echo-cred")}},
		Extensions: map[string][]byte{
			hub.PolicyExtension: hub.EncodeGrants([]hub.Grant{{Principal: "user:alice", Facet: "*", Level: hub.LevelManage}}),
		},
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
	if claim {
		iface := &schema.Interface{Name: "acme.echo", Version: "1.0.0", Types: ef.Def.Types, Services: ef.Def.Services, Sigils: ef.Def.Sigils}
		if r.ifaceDoc, err = iface.Encode(); err != nil {
			t.Fatal(err)
		}
		if r.ifaceHash, err = iface.Hash(); err != nil {
			t.Fatal(err)
		}
		ef.Def.Implements = r.ifaceHash
		doc.Extensions[hub.InterfacesExtension] = cbor.AppendBytes(cbor.AppendArrayHead(nil, 1), r.ifaceDoc)
	}
	if _, err := adminCli.Commit(ctx, 0, doc, 0); err != nil {
		t.Fatal(err)
	}
	echo := nd.New(nd.Options{ID: "echo", Auth: &wire.Auth{Scheme: "link", Credentials: cbor.AppendText(nil, "echo-secret")}})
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

func TestUserLinkCallsRemoteAsTheUser(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()

	var states []string
	var mu sync.Mutex
	link, err := inst.AddUserLink(ctx, UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
		Token:   func(context.Context, bool) (string, error) { return remote.userTok, nil },
		OnState: func(s string, _ error) { mu.Lock(); states = append(states, s); mu.Unlock() },
	})
	if err != nil {
		t.Fatal(err)
	}
	if inst.UserLink("acme") != link {
		t.Fatal("UserLink lookup")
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
	if link.State() != UserLinkConnected {
		t.Fatalf("state %q", link.State())
	}
	if got := link.AuthHeader(); got != "Bearer "+remote.userTok {
		t.Fatalf("auth header %q", got)
	}

	if err := inst.RemoveUserLink(ctx, "acme"); err != nil {
		t.Fatal(err)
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

// A link that fails to be added is closed while AddUserLink holds the instance's lock. Its OnState asks the
// instance for the link, which takes that lock, so a link that already ran would deadlock the two. It must not
// connect, nor report a state, before it is in place.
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
		stop() // writing the credential fails
		done := make(chan error, 1)
		go func() {
			_, err := inst.AddUserLink(failed, UserLinkConfig{
				ID:      "acme",
				BaseURL: "http://127.0.0.1:1",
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

func TestUserLinkRenewsRefusedToken(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var forced atomic.Int32
	l, err := StartUserLink(UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
		Token: func(_ context.Context, force bool) (string, error) {
			if force {
				forced.Add(1)
				return remote.userTok, nil // the refresh token gave a good one
			}
			return "expired-token", nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) && l.State() != UserLinkConnected {
		time.Sleep(25 * time.Millisecond)
	}
	if l.State() != UserLinkConnected || forced.Load() != 1 {
		t.Fatalf("state %q after %d forced renewals", l.State(), forced.Load())
	}
}

func TestUserLinkSignedOutUntilReauthorized(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var good atomic.Bool
	signedOut := make(chan error, 4)
	l, err := StartUserLink(UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
		Token: func(context.Context, bool) (string, error) {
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
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	select {
	case err := <-signedOut:
		if !errors.Is(err, ErrUserLinkAuth) {
			t.Fatalf("signed out with %v", err)
		}
	case <-ctx.Done():
		t.Fatal("never signed out")
	}
	good.Store(true)
	l.Reauthorize()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) && l.State() != UserLinkConnected {
		time.Sleep(25 * time.Millisecond)
	}
	if l.State() != UserLinkConnected {
		t.Fatalf("state %q after Reauthorize", l.State())
	}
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
	states := make(chan string, 32)
	l, err := StartUserLink(UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
		Token: func(context.Context, bool) (string, error) {
			if failing.Load() {
				return "", &net.OpError{Op: "dial", Err: errors.New("network is unreachable")}
			}
			return remote.userTok, nil
		},
		OnState: func(s string, _ error) { seen.Store(s, true); states <- s },
	})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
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
	defer func() { tokenTimeout = old }()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHub(t, ctx, time.Hour)
	defer remote.close()

	var hang atomic.Bool
	hang.Store(true)
	states := make(chan string, 32)
	var gotErr atomic.Value
	l, err := StartUserLink(UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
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
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	waitState(t, ctx, states, UserLinkOffline)
	if err, _ := gotErr.Load().(error); !errors.Is(err, context.DeadlineExceeded) || errors.Is(err, ErrUserLinkAuth) {
		t.Fatalf("offline with %v, want the token deadline, not an auth error", err)
	}
	hang.Store(false)
	l.Reauthorize()
	waitState(t, ctx, states, UserLinkConnected)
}

// A hub that takes the connection and never welcomes the session is given up on after the deadline, and its
// connection is closed rather than kept.
func TestUserLinkWelcomeHasADeadline(t *testing.T) {
	old := welcomeTimeout
	welcomeTimeout = 200 * time.Millisecond
	defer func() { welcomeTimeout = old }()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	released := make(chan struct{}, 4)
	idle := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		for { // reads, and says nothing: the client's side ends when it closes
			if _, _, err := c.Read(r.Context()); err != nil {
				released <- struct{}{}
				return
			}
		}
	}))
	defer idle.Close()
	mux := http.NewServeMux()
	hubSrv := httptest.NewServer(mux)
	defer hubSrv.Close()
	mux.HandleFunc(web.ConnectPath, func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(web.ConnectResponse{
			Ticket:           "t",
			SessionExpiresAt: time.Now().Add(time.Hour).Format(time.RFC3339),
			Endpoints:        web.Endpoints{WebSocket: "ws" + strings.TrimPrefix(idle.URL, "http")},
		})
	})

	states := make(chan string, 32)
	l, err := StartUserLink(UserLinkConfig{
		ID:      "acme",
		BaseURL: hubSrv.URL,
		Token:   func(context.Context, bool) (string, error) { return "alice-token", nil },
		OnState: func(s string, _ error) { states <- s },
	})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	waitState(t, ctx, states, UserLinkOffline)
	select {
	case <-released:
	case <-ctx.Done():
		t.Fatal("the connection to the silent hub was never closed")
	}
}

func TestUserLinkRefreshesTicketBeforeExpiry(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	// Sessions last 7 s; the link refreshes at 4/5 of that (minimum 5 s), so a call after 9 s needs a refresh.
	remote := startRemoteHub(t, ctx, 7*time.Second)
	defer remote.close()
	inst, err := Start(ctx, Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	var tokens atomic.Int32
	if _, err := inst.AddUserLink(ctx, UserLinkConfig{
		ID:      "acme",
		BaseURL: remote.httpBase,
		Token:   func(context.Context, bool) (string, error) { tokens.Add(1); return remote.userTok, nil },
	}); err != nil {
		t.Fatal(err)
	}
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

// Signing out and in again links the same hub again: the old credential is gone once the config no longer names
// it, and a new link stores its own.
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
	add := func() {
		t.Helper()
		if _, err := inst.AddUserLink(ctx, UserLinkConfig{
			ID:      "acme",
			BaseURL: remote.httpBase,
			Token:   func(context.Context, bool) (string, error) { return remote.userTok, nil },
		}); err != nil {
			t.Fatal(err)
		}
	}
	secrets := func() []string {
		t.Helper()
		names, err := inst.adminCli.ListSecrets(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, n := range names {
			if strings.HasPrefix(n, "user-link-acme") {
				out = append(out, n)
			}
		}
		return out
	}
	add()
	add() // signed in again without signing out
	if s := secrets(); len(s) != 1 {
		t.Fatalf("secrets after linking twice: %v", s)
	}
	if err := inst.RemoveUserLink(ctx, "acme"); err != nil {
		t.Fatal(err)
	}
	if s := secrets(); len(s) != 0 {
		t.Fatalf("secrets after signing out: %v", s)
	}
	add()
	if s := secrets(); len(s) != 1 {
		t.Fatalf("secrets after linking again: %v", s)
	}
}

// A remote facet's claim to an interface reaches the page through the user link when the local hub holds the
// interface's document (the web build's interfaces/), so integrations mounted for the interface find the facet. Without
// the document the facet still comes through, without the claim, rather than the local hub refusing the schema.
func TestUserLinkPassesInterfaceClaims(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	remote := startRemoteHubWith(t, ctx, time.Hour, true)
	defer remote.close()

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "echo.cbor"), remote.ifaceDoc, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "broken.cbor"), []byte("not an interface"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		dir  string
		want []byte
	}{
		{"with the document", dir, remote.ifaceHash},
		{"without it", "", nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			inst, err := Start(ctx, Config{InterfacesDir: tc.dir})
			if err != nil {
				t.Fatal(err)
			}
			defer inst.Close()
			if _, err := inst.AddUserLink(ctx, UserLinkConfig{
				ID:      "acme",
				BaseURL: remote.httpBase,
				Token:   func(context.Context, bool) (string, error) { return remote.userTok, nil },
			}); err != nil {
				t.Fatal(err)
			}
			cli := localClient(t, ctx, inst)
			defer cli.Close()
			waitFacet(t, cli, "acme/echo")
			if got := cli.Session().PeerFacet("acme/echo").Implements; !bytes.Equal(got, tc.want) {
				t.Fatalf("acme/echo implements %x, want %x", got, tc.want)
			}
			if res, err := cli.Call(ctx, "acme/echo", "ping", "hi"); err != nil || res != "user:alice:hi" {
				t.Fatalf("acme/echo.ping = %v, %v", res, err)
			}
		})
	}
}
