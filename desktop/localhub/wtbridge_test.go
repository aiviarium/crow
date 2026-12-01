package localhub

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/admin"
	"github.com/aiviarium/sparrow/go/adminiface"
	"github.com/aiviarium/sparrow/go/cbor"
	"github.com/aiviarium/sparrow/go/hub"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/transport/webtransport"
	"github.com/aiviarium/sparrow/go/web"
	"github.com/aiviarium/sparrow/go/wire"
)

// TestWTBridgeWebSocketToWebTransportOnlyHub proves that a WebSocket-only client
// connects through WTBridge to a WebTransport-only remote Sparrow hub and
// completes a real RPC ("ping").
func TestWTBridgeWebSocketToWebTransportOnlyHub(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	// 1. Start a remote Sparrow hub that ONLY exposes WebTransport for sessions
	//    (NO /sparrow/ws endpoint on the remote hub at all!).
	cert, certHash, err := webtransport.SelfSigned("127.0.0.1")
	if err != nil {
		t.Fatalf("SelfSigned: %v", err)
	}
	udpConn, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("ListenPacket: %v", err)
	}
	wtURL := fmt.Sprintf("https://127.0.0.1:%d/sparrow/wt", udpConn.LocalAddr().(*net.UDPAddr).Port)

	httpLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		_ = udpConn.Close()
		t.Fatalf("Listen tcp: %v", err)
	}
	remoteHTTPBase := "http://" + httpLn.Addr().String()

	_, ticketKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	tickets := &web.Tickets{
		Key:      ticketKey,
		Audience: wtURL,
		Lifetime: 60 * time.Second,
	}

	store, err := admin.OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	adminTok := "remote-admin-tok"
	userTok := "remote-user-tok"

	h, err := hub.New(hub.Options{
		Store:          store,
		Bootstrap:      []hub.Credential{{Token: adminTok, Principal: "user:admin"}},
		Tokens:         []hub.Credential{{Token: userTok, Principal: "user:alice"}},
		Web:            true,
		Authenticate:   hub.TicketAuth(tickets),
		ConnectTimeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatalf("hub.New: %v", err)
	}
	defer h.Close(time.Second)

	webSrv, err := web.NewServer(web.ServerOptions{
		Tickets:        tickets,
		Host:           h,
		AllowedOrigins: []string{"*"},
		MinHostAPI:     "3.0.0",
		Endpoints: web.Endpoints{
			WebTransport: wtURL,
			// Intentionally NO WebSocket endpoint!
		},
		CertHashes: [][]byte{certHash},
		Auth: &web.StaticTokens{
			SessionLifetime: time.Hour,
			Tokens:          []web.StaticToken{{Token: userTok, Principal: "user:alice"}},
		},
	})
	if err != nil {
		t.Fatalf("web.NewServer: %v", err)
	}

	wtSrv := webtransport.NewServer(webtransport.ServerOptions{
		TLSConfig:   &tls.Config{Certificates: []tls.Certificate{cert}},
		CheckOrigin: func(*http.Request) bool { return true },
	})
	wtMux := http.NewServeMux()
	wtMux.Handle("/sparrow/wt", h.WebTransportHandler(wtSrv))
	wtSrv.WT.H3.Handler = wtMux
	go func() { _ = wtSrv.Serve(udpConn) }()
	defer wtSrv.Close()

	// Remote HTTP server mounts ONLY Web Profile HTTP endpoints (no /sparrow/ws).
	httpMux := http.NewServeMux()
	webSrv.Mount(httpMux)
	remoteHTTPSrv := &http.Server{Handler: httpMux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = remoteHTTPSrv.Serve(httpLn) }()
	defer remoteHTTPSrv.Close()

	// Configure a service node ("echo") on the remote hub over WebTransport.
	adminNode := nd.New(nd.Options{
		Auth: &wire.Auth{Scheme: "bearer", Credentials: cbor.AppendText(nil, adminTok)},
	})
	if err := adminNode.Dial(ctx, wtURL, nd.DialOptions{CertHashes: [][]byte{certHash}}); err != nil {
		t.Fatalf("adminNode.Dial: %v", err)
	}
	defer adminNode.Close()

	adminCli, err := admin.NewClient(adminNode.Session(), adminiface.Name)
	if err != nil {
		t.Fatalf("admin.NewClient: %v", err)
	}
	if err := adminCli.SetSecret(ctx, "echo-cred", []byte("echo-secret")); err != nil {
		t.Fatalf("SetSecret: %v", err)
	}
	doc := &admin.Config{
		Nodes: map[string]*admin.NodeConfig{
			"echo": {Link: admin.DialIn("echo-cred")},
		},
		Extensions: map[string][]byte{
			hub.PolicyExtension: hub.EncodeGrants([]hub.Grant{
				{Principal: "user:alice", Facet: "*", Level: hub.LevelUse},
			}),
		},
	}
	if _, err := adminCli.Commit(ctx, 0, doc, 0); err != nil {
		t.Fatalf("Commit: %v", err)
	}

	fb := nd.NewFacet("echo", "1.0.0")
	fb.Service("Echo").Method("ping", nd.String, nd.String, func(ctx context.Context, c *session.ServerCall) (any, error) {
		in, _ := c.Input()
		return "wt-pong:" + in.(string), nil
	})
	echoNode := nd.New(nd.Options{
		ID:   "echo",
		Auth: &wire.Auth{Scheme: "link", Credentials: cbor.AppendText(nil, "echo-secret")},
	})
	if _, err := echoNode.Add(ctx, fb.MustBuild()); err != nil {
		t.Fatalf("echoNode.Add: %v", err)
	}
	if err := echoNode.Dial(ctx, wtURL, nd.DialOptions{CertHashes: [][]byte{certHash}}); err != nil {
		t.Fatalf("echoNode.Dial: %v", err)
	}
	defer echoNode.Close()

	// 2. Start WTBridge targeting the WebTransport-only remote hub.
	bridge, err := StartWTBridge(WTBridgeOptions{RemoteBaseURL: remoteHTTPBase})
	if err != nil {
		t.Fatalf("StartWTBridge: %v", err)
	}
	defer bridge.Close()

	// 3. Call POST /sparrow/connect through the bridge (just like a WebView would).
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, bridge.BaseURL()+"/sparrow/connect", bytes.NewReader([]byte(`{"client":{"hostApi":"3.2.0"}}`)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+userTok)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("bridge /sparrow/connect: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("bridge /sparrow/connect HTTP %d: %s", resp.StatusCode, body)
	}

	var connResp struct {
		Ticket    string `json:"ticket"`
		Endpoints struct {
			WebTransport string `json:"webtransport"`
			WebSocket    string `json:"websocket"`
		} `json:"endpoints"`
	}
	if err := json.Unmarshal(body, &connResp); err != nil {
		t.Fatalf("unmarshal connect: %v", err)
	}
	if connResp.Endpoints.WebTransport != "" {
		t.Fatalf("expected bridge to omit webtransport endpoint, got %q", connResp.Endpoints.WebTransport)
	}
	if connResp.Endpoints.WebSocket != bridge.WebSocketURL() {
		t.Fatalf("bridge websocket = %q, want %q", connResp.Endpoints.WebSocket, bridge.WebSocketURL())
	}

	// 4. Dial the bridge's loopback WebSocket endpoint (pure WS client!) and
	//    verify a real RPC succeeds against the WebTransport-only remote hub.
	wsClient := nd.New(nd.Options{
		Auth: &wire.Auth{Scheme: "bearer", Credentials: cbor.AppendText(nil, connResp.Ticket)},
	})
	if err := wsClient.Dial(ctx, connResp.Endpoints.WebSocket, nd.DialOptions{}); err != nil {
		t.Fatalf("wsClient.Dial via bridge: %v", err)
	}
	defer wsClient.Close()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && wsClient.Session().PeerFacet("echo") == nil {
		time.Sleep(20 * time.Millisecond)
	}
	if wsClient.Session().PeerFacet("echo") == nil {
		t.Fatal("echo facet not visible through WTBridge")
	}

	got, err := wsClient.Call(ctx, "echo", "ping", "hello-bridge")
	if err != nil {
		t.Fatalf("echo.ping via WTBridge: %v", err)
	}
	if got != "wt-pong:hello-bridge" {
		t.Fatalf("echo.ping = %v, want %q", got, "wt-pong:hello-bridge")
	}
}
