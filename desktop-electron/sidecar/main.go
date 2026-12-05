// Command crow-electron-sidecar runs the desktop app's local Sparrow hub and talks newline-delimited JSON with the
// Electron main process on stdin and stdout. Logs go to stderr.
package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"

	"github.com/aiviarium/crow/desktop-electron/sidecar/internal/forward"
	"github.com/aiviarium/crow/desktop-electron/sidecar/internal/localhub"
	"github.com/aiviarium/sparrow/go/cbor"
	"github.com/aiviarium/sparrow/go/client"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/releasesig"
	"github.com/aiviarium/sparrow/go/session"
)

type inMsg struct {
	Type       string                `json:"type"`
	ID         int64                 `json:"id,omitempty"`
	ReqID      int64                 `json:"reqId,omitempty"`
	DataDir    string                `json:"dataDir,omitempty"`
	ModulesDir string                `json:"modulesDir,omitempty"`
	Principal  string                `json:"principal,omitempty"`
	RootKeys   []string              `json:"rootKeys,omitempty"`
	Peers      []localhub.PeerConfig `json:"peers,omitempty"`
	Publish    bool                  `json:"publish,omitempty"`
	LinkID     string                `json:"linkId,omitempty"`
	BaseURL    string                `json:"baseUrl,omitempty"`
	// Pin is the hex SHA-256 of a linked hub's SubjectPublicKeyInfo, for a hub whose certificate no CA signs.
	Pin    string `json:"pin,omitempty"`
	PeerID string `json:"peerId,omitempty"`
	Token  string `json:"token,omitempty"`
	Error  string `json:"error,omitempty"`
	// Sums and Sig are a release's SHA256SUMS and SHA256SUMS.sig (absent when the release has none).
	Sums string  `json:"sums,omitempty"`
	Sig  *string `json:"sig,omitempty"`
	// SignedOut says that a token request failed because the sign-in is over, not because it could not be
	// renewed right now.
	SignedOut bool `json:"signedOut,omitempty"`
}

type tokenReply struct {
	token string
	err   error
}

// errSignedOut is what a token request answers when the app says the sign-in is over.
func errSignedOut(msg string) error {
	return fmt.Errorf("%w: %s", client.ErrSignedOut, msg)
}

type wire struct {
	mu  sync.Mutex
	enc *json.Encoder
}

func (w *wire) send(v any) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.enc.Encode(v); err != nil {
		slog.Warn("sidecar: write to main process failed", "err", err)
	}
}

type daemon struct {
	ctx  context.Context
	out  *wire
	log  *slog.Logger
	mu   sync.Mutex
	inst *localhub.Instance

	nextReqID atomic.Int64
	tokMu     sync.Mutex
	tokWait   map[int64]chan tokenReply
	closed    bool
}

func newDaemon(ctx context.Context, out *wire, log *slog.Logger) *daemon {
	return &daemon{
		ctx:     ctx,
		out:     out,
		log:     log,
		tokWait: map[int64]chan tokenReply{},
	}
}

func (d *daemon) replyResult(id int64, res any, err error) {
	msg := map[string]any{"type": "result", "id": id}
	if err != nil {
		msg["error"] = err.Error()
	} else {
		msg["result"] = res
	}
	d.out.send(msg)
}

func (d *daemon) getInst() (*localhub.Instance, error) {
	d.mu.Lock()
	inst := d.inst
	d.mu.Unlock()
	if inst == nil {
		return nil, errors.New("sidecar: local hub is not initialized")
	}
	return inst, nil
}

func (d *daemon) handleInit(m inMsg) {
	d.mu.Lock()
	already := d.inst != nil
	d.mu.Unlock()
	if already {
		d.replyResult(m.ID, nil, errors.New("sidecar: already initialized"))
		return
	}
	inst, err := localhub.Start(d.ctx, localhub.Config{
		DataDir:    m.DataDir,
		ModulesDir: m.ModulesDir,
		Principal:  m.Principal,
		RootKeys:   m.RootKeys,
		Peers:      m.Peers,
		Logger:     d.log,
		Publish:    m.Publish,
		PublishAs:  "electron",
	})
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	if err := attachBuiltInDesktopNode(d.ctx, inst); err != nil {
		d.log.Warn("sidecar: failed to attach built-in desktop node", "err", err)
	}
	d.mu.Lock()
	d.inst = inst
	d.mu.Unlock()
	d.log.Info("sparrow desktop local hub ready",
		"web", inst.Info.BaseURL,
		"webtransport", inst.Info.WebTransport,
		"websocket", inst.Info.WebSocket,
	)
	d.replyResult(m.ID, map[string]any{"local": inst.Info}, nil)
}

func (d *daemon) requestToken(ctx context.Context, linkID string, force bool) (string, error) {
	reqID := d.nextReqID.Add(1)
	ch := make(chan tokenReply, 1)
	d.tokMu.Lock()
	if d.closed {
		d.tokMu.Unlock()
		return "", errors.New("sidecar shutting down")
	}
	d.tokWait[reqID] = ch
	d.tokMu.Unlock()

	defer func() {
		d.tokMu.Lock()
		delete(d.tokWait, reqID)
		d.tokMu.Unlock()
	}()

	d.out.send(map[string]any{
		"type":   "tokenRequest",
		"reqId":  reqID,
		"linkId": linkID,
		"force":  force,
	})

	select {
	case rep := <-ch:
		return rep.token, rep.err
	case <-ctx.Done():
		return "", ctx.Err()
	case <-d.ctx.Done():
		return "", d.ctx.Err()
	}
}

func (d *daemon) handleTokenResponse(m inMsg) {
	d.tokMu.Lock()
	ch := d.tokWait[m.ReqID]
	d.tokMu.Unlock()
	if ch == nil {
		return
	}
	var err error
	switch {
	case m.Error != "" && m.SignedOut:
		err = errSignedOut(m.Error)
	case m.Error != "":
		err = errors.New(m.Error)
	}
	select {
	case ch <- tokenReply{token: m.Token, err: err}:
	default:
	}
}

func (d *daemon) handleAddUserLink(m inMsg) {
	inst, err := d.getInst()
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	linkID := m.LinkID
	var pin []byte
	if m.Pin != "" {
		if pin, err = hex.DecodeString(m.Pin); err != nil || len(pin) != sha256.Size {
			d.replyResult(m.ID, nil, errors.New("sidecar: pin must be 64 hex characters"))
			return
		}
	}
	_, err = inst.AddUserLink(d.ctx, localhub.UserLinkConfig{
		ID:      linkID,
		BaseURL: m.BaseURL,
		Pin:     pin,
		Token: func(ctx context.Context, force bool) (string, error) {
			return d.requestToken(ctx, linkID, force)
		},
		OnState: func(state string, stateErr error) {
			ev := map[string]any{
				"type":   "userLinkState",
				"linkId": linkID,
				"state":  state,
			}
			if l := inst.UserLink(linkID); l != nil {
				if t := l.Transport(); t != "" {
					ev["transport"] = t
				}
			}
			if stateErr != nil {
				ev["error"] = stateErr.Error()
			}
			d.out.send(ev)
		},
		Logger: d.log,
	})
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	d.replyResult(m.ID, map[string]any{"ok": true}, nil)
}

func (d *daemon) handleRemoveUserLink(m inMsg) {
	inst, err := d.getInst()
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	if err := inst.RemoveUserLink(d.ctx, m.LinkID); err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	d.replyResult(m.ID, map[string]any{"ok": true}, nil)
}

func (d *daemon) handleReauthorizeUserLink(m inMsg) {
	inst, err := d.getInst()
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	if l := inst.UserLink(m.LinkID); l != nil {
		l.Reauthorize()
	}
	d.replyResult(m.ID, map[string]any{"ok": true}, nil)
}

// handleCheckRelease checks a release's SHA256SUMS against its SHA256SUMS.sig and the org's release keys, with
// sparrow's releasesig. A bad signature is an error; a missing one, or no key to check with, is a warning.
func (d *daemon) handleCheckRelease(m inMsg) {
	var sig []byte
	if m.Sig != nil {
		sig = []byte(*m.Sig)
	}
	st, err := releasesig.Check([]byte(m.Sums), sig, releasesig.Keys())
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	d.replyResult(m.ID, map[string]any{"signed": st.Signed, "fingerprint": st.Fingerprint, "warning": st.Warning}, nil)
}

func (d *daemon) handleRemovePeer(m inMsg) {
	inst, err := d.getInst()
	if err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	if err := inst.RemovePeer(d.ctx, m.PeerID); err != nil {
		d.replyResult(m.ID, nil, err)
		return
	}
	d.replyResult(m.ID, map[string]any{"ok": true}, nil)
}

func (d *daemon) shutdown() {
	d.tokMu.Lock()
	d.closed = true
	for id, ch := range d.tokWait {
		select {
		case ch <- tokenReply{err: errors.New("sidecar shutting down")}:
		default:
		}
		delete(d.tokWait, id)
	}
	d.tokMu.Unlock()

	d.mu.Lock()
	inst := d.inst
	d.inst = nil
	d.mu.Unlock()
	if inst != nil {
		inst.Close()
	}
}

func attachBuiltInDesktopNode(ctx context.Context, inst *localhub.Instance) error {
	fb := nd.NewFacet("desktop", "1.0.0")
	svc := fb.Service("Desktop")
	svc.Method("info", nd.Unit, nd.String, func(ctx context.Context, c *session.ServerCall) (any, error) {
		b, _ := json.Marshal(map[string]any{
			"os":           runtime.GOOS,
			"arch":         runtime.GOARCH,
			"webtransport": inst.Info.WebTransport,
			"websocket":    inst.Info.WebSocket,
		})
		return string(b), nil
	}, nd.Idempotent())
	var mu sync.Mutex
	var self *nd.Node
	forward.Add(fb, svc, func() *nd.Node { mu.Lock(); defer mu.Unlock(); return self }, forward.SystemOpener)
	f := fb.MustBuild()
	f.Def.Annotations["app.locality"] = cbor.AppendText(nil, "local")
	n, err := inst.AttachLocalNode(ctx, "desktop", f)
	if err != nil {
		return err
	}
	mu.Lock()
	self = n
	mu.Unlock()
	return inst.AllowCalls(ctx, "desktop")
}

func readLoop(r *os.File, d *daemon) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 16*1024*1024)
	for sc.Scan() {
		var m inMsg
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			slog.Warn("sidecar: bad message", "err", err)
			continue
		}
		switch m.Type {
		case "init":
			go d.handleInit(m)
		case "addUserLink":
			go d.handleAddUserLink(m)
		case "removeUserLink":
			go d.handleRemoveUserLink(m)
		case "reauthorizeUserLink":
			go d.handleReauthorizeUserLink(m)
		case "removePeer":
			go d.handleRemovePeer(m)
		case "checkRelease":
			go d.handleCheckRelease(m)
		case "tokenResponse":
			d.handleTokenResponse(m)
		case "shutdown":
			return
		default:
			if m.ID != 0 {
				d.replyResult(m.ID, nil, fmt.Errorf("unknown command %q", m.Type))
			}
		}
	}
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	out := &wire{enc: json.NewEncoder(os.Stdout)}
	d := newDaemon(ctx, out, log)

	done := make(chan struct{})
	go func() {
		readLoop(os.Stdin, d)
		close(done)
	}()

	select {
	case <-ctx.Done():
	case <-done:
	}
	cancel()
	d.shutdown()
}
