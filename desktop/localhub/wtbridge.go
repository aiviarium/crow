package localhub

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/status"
	"github.com/aiviarium/sparrow/go/transport"
	"github.com/aiviarium/sparrow/go/transport/websocket"
	"github.com/aiviarium/sparrow/go/transport/webtransport"
	"github.com/aiviarium/sparrow/go/web"
)

const bridgeMaxMessageSize = 16 << 20 // 16 MiB relay ceiling; session enforces actual maxMessageSize

// WTBridge is a loopback HTTP + WebSocket bridge that lets WebViews without
// native WebTransport (WebKitGTK / WKWebView) connect in Direct Mode to a
// remote Sparrow hub over real HTTP/3 WebTransport.
type WTBridge struct {
	remoteBaseURL string
	baseURL       string
	wsURL         string
	httpClient    *http.Client
	srv           *http.Server
	log           *slog.Logger

	mu         sync.RWMutex
	wtURL      string
	remoteWS   string
	certHashes [][]byte
	closed     bool
	conns      map[transport.Conn]struct{}
}

// WTBridgeOptions configures a WTBridge.
type WTBridgeOptions struct {
	RemoteBaseURL string
	HTTPClient    *http.Client
	Logger        *slog.Logger
}

// StartWTBridge starts a loopback bridge bound to 127.0.0.1:0 targeting RemoteBaseURL.
func StartWTBridge(opts WTBridgeOptions) (*WTBridge, error) {
	remote := strings.TrimRight(strings.TrimSpace(opts.RemoteBaseURL), "/")
	if remote == "" {
		return nil, errors.New("wtbridge: RemoteBaseURL is required")
	}
	hc := opts.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 30 * time.Second}
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("wtbridge: listen: %w", err)
	}
	addr := ln.Addr().String()
	b := &WTBridge{
		remoteBaseURL: remote,
		baseURL:       "http://" + addr,
		wsURL:         "ws://" + addr + "/sparrow/ws",
		httpClient:    hc,
		log:           logger,
		conns:         map[transport.Conn]struct{}{},
	}

	mux := http.NewServeMux()
	mux.HandleFunc(web.AuthPath, b.handleProxy)
	mux.HandleFunc(web.ConnectPath, b.handleConnect)
	mux.HandleFunc(web.SchemaPath, b.handleProxy)
	mux.HandleFunc(web.ModsPath, b.handleProxy)
	mux.HandleFunc("/sparrow/ws", b.handleWS)

	b.srv = &http.Server{
		Handler:           b.withCORS(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() { _ = b.srv.Serve(ln) }()
	return b, nil
}

// BaseURL returns the loopback HTTP base URL (e.g. "http://127.0.0.1:54321").
func (b *WTBridge) BaseURL() string { return b.baseURL }

// WebSocketURL returns the loopback WebSocket URL (e.g. "ws://127.0.0.1:54321/sparrow/ws").
func (b *WTBridge) WebSocketURL() string { return b.wsURL }

// RemoteBaseURL returns the remote hub HTTP base URL this bridge targets.
func (b *WTBridge) RemoteBaseURL() string { return b.remoteBaseURL }

// Close shuts down the loopback HTTP server and any active bridged connections.
func (b *WTBridge) Close() error {
	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return nil
	}
	b.closed = true
	conns := make([]transport.Conn, 0, len(b.conns))
	for c := range b.conns {
		conns = append(conns, c)
	}
	b.conns = map[transport.Conn]struct{}{}
	b.mu.Unlock()

	for _, c := range conns {
		_ = c.Close(status.Unavailable, "bridge closed")
	}
	return b.srv.Close()
}

func (b *WTBridge) trackConn(c transport.Conn) {
	b.mu.Lock()
	if !b.closed {
		b.conns[c] = struct{}{}
	}
	b.mu.Unlock()
}

func (b *WTBridge) untrackConn(c transport.Conn) {
	b.mu.Lock()
	delete(b.conns, c)
	b.mu.Unlock()
}

func (b *WTBridge) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Add("Vary", "Origin")
		} else {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		}
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Max-Age", "600")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (b *WTBridge) handleProxy(w http.ResponseWriter, r *http.Request) {
	targetURL := b.remoteBaseURL + r.URL.RequestURI()
	req, err := http.NewRequestWithContext(r.Context(), r.Method, targetURL, nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if auth := r.Header.Get("Authorization"); auth != "" {
		req.Header.Set("Authorization", auth)
	}
	if acc := r.Header.Get("Accept"); acc != "" {
		req.Header.Set("Accept", acc)
	}
	if inm := r.Header.Get("If-None-Match"); inm != "" {
		req.Header.Set("If-None-Match", inm)
	}

	resp, err := b.httpClient.Do(req)
	if err != nil {
		http.Error(w, "wtbridge upstream error: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	for _, hdr := range []string{"Content-Type", "Cache-Control", "ETag"} {
		if v := resp.Header.Get(hdr); v != "" {
			w.Header().Set(hdr, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 64<<20))
}

func (b *WTBridge) handleConnect(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		http.Error(w, "POST only", http.StatusMethodNotAllowed)
		return
	}
	rawBody, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}

	// If this is a ticket refresh referencing our loopback WS URL, rewrite
	// refresh.endpoint back to the remote hub's real endpoint before forwarding.
	rawBody = b.rewriteRefreshRequest(rawBody)

	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, b.remoteBaseURL+web.ConnectPath, bytes.NewReader(rawBody))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if ct := r.Header.Get("Content-Type"); ct != "" {
		req.Header.Set("Content-Type", ct)
	} else {
		req.Header.Set("Content-Type", "application/json")
	}
	if auth := r.Header.Get("Authorization"); auth != "" {
		req.Header.Set("Authorization", auth)
	}

	resp, err := b.httpClient.Do(req)
	if err != nil {
		http.Error(w, "wtbridge connect error: "+err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		http.Error(w, "wtbridge read error: "+err.Error(), http.StatusBadGateway)
		return
	}
	if resp.StatusCode != http.StatusOK {
		if ct := resp.Header.Get("Content-Type"); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
		w.WriteHeader(resp.StatusCode)
		_, _ = w.Write(respBody)
		return
	}

	var payload map[string]any
	if err := json.Unmarshal(respBody, &payload); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(respBody)
		return
	}

	// Only rewrite full connect responses that include endpoints (not refresh responses).
	if epRaw, ok := payload["endpoints"].(map[string]any); ok {
		wtURL, _ := epRaw["webtransport"].(string)
		remoteWS, _ := epRaw["websocket"].(string)
		var certHashes [][]byte
		if hashesRaw, ok := payload["serverCertificateHashes"].([]any); ok {
			for _, item := range hashesRaw {
				if s, ok := item.(string); ok {
					if h, err := decodeCertHash(s); err == nil && len(h) == 32 {
						certHashes = append(certHashes, h)
					}
				}
			}
		}

		b.mu.Lock()
		b.wtURL = strings.TrimSpace(wtURL)
		b.remoteWS = strings.TrimSpace(remoteWS)
		b.certHashes = certHashes
		b.mu.Unlock()

		// Present only our loopback WebSocket leg to the WebView so WebKitGTK /
		// WKWebView connects cleanly to the bridge, which dials remote HTTP/3 WT.
		payload["endpoints"] = map[string]any{
			"websocket": b.wsURL,
		}
		delete(payload, "serverCertificateHashes")
	}

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(payload)
}

func (b *WTBridge) rewriteRefreshRequest(raw []byte) []byte {
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		return raw
	}
	ref, ok := body["refresh"].(map[string]any)
	if !ok {
		return raw
	}
	ep, _ := ref["endpoint"].(string)
	if ep != b.wsURL {
		return raw
	}
	b.mu.RLock()
	target := b.wtURL
	if target == "" {
		target = b.remoteWS
	}
	b.mu.RUnlock()
	if target == "" {
		return raw
	}
	ref["endpoint"] = target
	out, err := json.Marshal(body)
	if err != nil {
		return raw
	}
	return out
}

func (b *WTBridge) handleWS(w http.ResponseWriter, r *http.Request) {
	b.mu.RLock()
	wtURL := b.wtURL
	remoteWS := b.remoteWS
	certHashes := append([][]byte(nil), b.certHashes...)
	b.mu.RUnlock()

	if wtURL == "" && remoteWS == "" {
		http.Error(w, "wtbridge: POST /sparrow/connect must succeed before /sparrow/ws", http.StatusServiceUnavailable)
		return
	}

	wsConn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		CheckOrigin: func(*http.Request) bool { return true },
	})
	if err != nil {
		return
	}
	wsConn.SetReadLimit(bridgeMaxMessageSize)
	b.trackConn(wsConn)
	defer b.untrackConn(wsConn)

	dialCtx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	var upConn transport.Conn
	if wtURL != "" {
		upConn, err = webtransport.Dial(dialCtx, wtURL, &webtransport.DialOptions{
			CertHashes: certHashes,
		})
	} else {
		upConn, err = websocket.Dial(dialCtx, remoteWS, &websocket.DialOptions{
			HTTPClient: b.httpClient,
		})
	}
	cancel()
	if err != nil {
		b.log.Warn("wtbridge upstream dial failed", "wt", wtURL, "ws", remoteWS, "err", err)
		_ = wsConn.Close(status.Unavailable, "upstream dial failed")
		return
	}
	upConn.SetReadLimit(bridgeMaxMessageSize)
	b.trackConn(upConn)
	defer b.untrackConn(upConn)

	relayCtx := context.Background()
	wsLane, err := wsConn.SharedLane(relayCtx)
	if err != nil {
		_ = upConn.Close(status.Unavailable, "local lane error")
		_ = wsConn.Close(status.Unavailable, "local lane error")
		return
	}
	upLane, err := upConn.SharedLane(relayCtx)
	if err != nil {
		_ = upConn.Close(status.Unavailable, "upstream lane error")
		_ = wsConn.Close(status.Unavailable, "upstream lane error")
		return
	}

	var wg sync.WaitGroup
	wg.Add(2)

	// Loopback WS -> Remote WT
	go func() {
		defer wg.Done()
		for {
			msg, err := wsLane.ReadMessage()
			if err != nil {
				code, reason := closeDetails(err)
				_ = upConn.Close(code, reason)
				return
			}
			if err := upLane.WriteMessage(msg); err != nil {
				code, reason := closeDetails(err)
				_ = wsConn.Close(code, reason)
				return
			}
		}
	}()

	// Remote WT -> Loopback WS
	go func() {
		defer wg.Done()
		for {
			msg, err := upLane.ReadMessage()
			if err != nil {
				code, reason := closeDetails(err)
				_ = wsConn.Close(code, reason)
				return
			}
			if err := wsLane.WriteMessage(msg); err != nil {
				code, reason := closeDetails(err)
				_ = upConn.Close(code, reason)
				return
			}
		}
	}()

	wg.Wait()
	_ = wsConn.Close(status.OK, "")
	_ = upConn.Close(status.OK, "")
}

func closeDetails(err error) (status.Code, string) {
	if err == nil || errors.Is(err, io.EOF) {
		return status.OK, ""
	}
	var ce *transport.CloseError
	if errors.As(err, &ce) {
		return ce.Code, ce.Reason
	}
	return status.Unavailable, err.Error()
}

func decodeCertHash(s string) ([]byte, error) {
	s = strings.TrimSpace(s)
	if b, err := web.DecodeHash(s); err == nil && len(b) == 32 {
		return b, nil
	}
	if b, err := base64.StdEncoding.DecodeString(s); err == nil && len(b) == 32 {
		return b, nil
	}
	if b, err := hex.DecodeString(s); err == nil && len(b) == 32 {
		return b, nil
	}
	return nil, fmt.Errorf("invalid cert hash: %q", s)
}
