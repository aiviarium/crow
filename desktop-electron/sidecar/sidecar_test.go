package main

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/admin"
	"github.com/aiviarium/sparrow/go/hub"
	"github.com/aiviarium/sparrow/go/transport/webtransport"
	"github.com/aiviarium/sparrow/go/web"
)

// startTestRemoteHub starts a hub with the web profile over HTTPS, with a self-signed certificate of the given pin.
func startTestRemoteHub(t *testing.T, ctx context.Context) (origin string, pin []byte, userTok string, closeFn func()) {
	t.Helper()
	userTok = "alice-token"
	cert, certHash, err := webtransport.SelfSigned("127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	leaf, _ := x509.ParseCertificate(cert.Certificate[0])
	pin = hub.PinFor(leaf)
	udp, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	wtURL := fmt.Sprintf("https://127.0.0.1:%d/sparrow/wt", udp.LocalAddr().(*net.UDPAddr).Port)
	httpLn, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}})
	if err != nil {
		t.Fatal(err)
	}
	origin = "https://" + httpLn.Addr().String()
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
	webSrv, err := web.NewServer(web.ServerOptions{
		Tickets:        tickets,
		Host:           h,
		AllowedOrigins: []string{"*"},
		MinHostAPI:     "3.0.0",
		Endpoints:      web.Endpoints{WebTransport: wtURL},
		CertHashes:     [][]byte{certHash},
		Auth: &web.StaticTokens{
			SessionLifetime: time.Hour,
			Tokens:          []web.StaticToken{{Token: userTok, Principal: "user:alice"}},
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

	httpMux := http.NewServeMux()
	webSrv.Mount(httpMux)
	httpSrv := &http.Server{Handler: httpMux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = httpSrv.Serve(httpLn) }()

	return origin, pin, userTok, func() {
		_ = httpSrv.Close()
		_ = wtSrv.Close()
		h.Close(time.Second)
	}
}

// TestSidecarProtocol runs the slim sidecar binary: init -> user link + tokenRequest/tokenResponse ->
// removeUserLink -> removePeer -> shutdown on EOF.
func TestSidecarProtocol(t *testing.T) {
	if testing.Short() {
		t.Skip("builds and runs the sidecar")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()

	dir := t.TempDir()
	bin := filepath.Join(dir, "sidecar")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}

	remoteBase, remotePin, remoteTok, closeRemote := startTestRemoteHub(t, ctx)
	defer closeRemote()

	cmd := exec.Command(bin)
	cmd.Env = append(os.Environ(), "HOME="+dir, "XDG_CONFIG_HOME="+filepath.Join(dir, "xdg"))
	stdin, _ := cmd.StdinPipe()
	stdout, _ := cmd.StdoutPipe()
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill() }()

	lines := make(chan map[string]any, 32)
	go func() {
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 1<<16), 1<<24)
		for sc.Scan() {
			var m map[string]any
			if json.Unmarshal(sc.Bytes(), &m) == nil {
				lines <- m
			}
		}
		close(lines)
	}()
	next := func() map[string]any {
		select {
		case m, ok := <-lines:
			if !ok {
				t.Fatal("sidecar exited")
			}
			return m
		case <-time.After(20 * time.Second):
			t.Fatal("timed out waiting for the sidecar")
			return nil
		}
	}
	send := func(v any) {
		b, _ := json.Marshal(v)
		_, _ = stdin.Write(append(b, '\n'))
	}

	// Commands before init are rejected.
	send(map[string]any{"type": "removePeer", "id": 99, "peerId": "x"})
	if res := next(); res["type"] != "result" || res["error"] == nil {
		t.Fatalf("expected error before init, got %v", res)
	}

	// 1. Initialize the embedded local hub.
	send(map[string]any{
		"type":    "init",
		"id":      1,
		"dataDir": filepath.Join(dir, "hub-data"),
		"publish": false,
	})
	initRes := next()
	if initRes["type"] != "result" || initRes["id"].(float64) != 1 || initRes["error"] != nil {
		t.Fatalf("init failed: %v", initRes)
	}
	resMap := initRes["result"].(map[string]any)
	local := resMap["local"].(map[string]any)
	for _, k := range []string{"baseUrl", "webtransport", "websocket", "certHash", "token"} {
		if s, _ := local[k].(string); s == "" {
			t.Fatalf("missing local.%s in %v", k, local)
		}
	}
	if !strings.HasPrefix(local["baseUrl"].(string), "http://127.0.0.1:") {
		t.Fatalf("unexpected baseUrl %v", local["baseUrl"])
	}

	// 2. Add a user link and respond to tokenRequest; wait for connected userLinkState.
	send(map[string]any{
		"type":    "addUserLink",
		"id":      2,
		"linkId":  "acme",
		"baseUrl": remoteBase,
		"pin":     hex.EncodeToString(remotePin),
	})
	sawAddResult := false
	sawConnected := false
	for !sawAddResult || !sawConnected {
		m := next()
		switch m["type"] {
		case "result":
			if m["id"].(float64) == 2 {
				if m["error"] != nil {
					t.Fatalf("addUserLink error: %v", m["error"])
				}
				sawAddResult = true
			}
		case "tokenRequest":
			if m["linkId"] != "acme" {
				t.Fatalf("unexpected linkId %v", m)
			}
			send(map[string]any{
				"type":  "tokenResponse",
				"reqId": m["reqId"],
				"token": remoteTok,
			})
		case "userLinkState":
			if m["linkId"] == "acme" && m["state"] == "connected" {
				sawConnected = true
			}
		}
	}

	// 3. Remove the user link.
	send(map[string]any{"type": "removeUserLink", "id": 3, "linkId": "acme"})
	for {
		m := next()
		if m["type"] == "result" && m["id"].(float64) == 3 {
			if m["error"] != nil {
				t.Fatalf("removeUserLink error: %v", m["error"])
			}
			break
		}
	}

	// 4. Remove a peer (succeeds cleanly on config).
	send(map[string]any{"type": "removePeer", "id": 4, "peerId": "nonexistent"})
	for {
		m := next()
		if m["type"] == "result" && m["id"].(float64) == 4 {
			if m["error"] != nil {
				t.Fatalf("removePeer error: %v", m["error"])
			}
			break
		}
	}

	// 5. Shutdown on stdin EOF.
	_ = stdin.Close()
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	select {
	case err := <-exited:
		if err != nil {
			t.Fatalf("sidecar exited with error: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("sidecar did not exit on EOF")
	}
}
