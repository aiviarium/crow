package forward_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aiviarium/crow/desktop-electron/sidecar/internal/forward"
	"github.com/aiviarium/crow/desktop-electron/sidecar/internal/localhub"
	"github.com/aiviarium/sparrow/go/cbor"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/status"
	"github.com/aiviarium/sparrow/go/value"
	"github.com/aiviarium/sparrow/go/wire"
)

// echoFacet is a node's byte-stream method, as a port forward is:
// Net.connect({port, data}) answers what data sends in capitals, for port
// 7 only.
func echoFacet() *nd.Facet {
	fb := nd.NewFacet("svc", "1.0.0")
	in := fb.Struct("Connect", nd.Field("port", nd.Uint), nd.Field("data", nd.ByteStream()))
	fb.Service("Net").Method("connect", in, nd.ByteStream(), func(ctx context.Context, c *session.ServerCall) (any, error) {
		v, err := c.Input()
		if err != nil {
			return nil, err
		}
		s := v.(value.Struct)
		if s[0] != uint64(7) {
			return nil, &session.Error{Code: status.PermissionDenied, Message: "not port 7"}
		}
		w := c.Writer(ctx, 0)
		r := bufio.NewReader(c.Reader(uint64(s[1].(value.Token))))
		for {
			l, err := r.ReadString('\n')
			if len(l) > 0 {
				if _, err := w.Write([]byte(strings.ToUpper(l))); err != nil {
					return nil, err
				}
			}
			if err != nil {
				return nil, w.Close()
			}
		}
	})
	return fb.MustBuild()
}

type opened struct {
	mu      sync.Mutex
	targets []string
}

func (o *opened) open(t string) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.targets = append(o.targets, t)
	return nil
}

func client(t *testing.T, ctx context.Context, inst *localhub.Instance) *nd.Node {
	t.Helper()
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, inst.Info.BaseURL+"/sparrow/connect", bytes.NewReader([]byte(`{"client":{"hostApi":"3.2.0"}}`)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+inst.Info.Token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var cr struct {
		Ticket string `json:"ticket"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&cr); err != nil {
		t.Fatal(err)
	}
	hash, _ := hex.DecodeString(inst.Info.CertHash)
	cli := nd.New(nd.Options{Auth: &wire.Auth{Scheme: "bearer", Credentials: cbor.AppendText(nil, cr.Ticket)}})
	if err := cli.Dial(ctx, inst.Info.WebTransport, nd.DialOptions{CertHashes: [][]byte{hash}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cli.Close)
	return cli
}

func wait(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); !cond(); {
		if time.Now().After(deadline) {
			t.Fatalf("%s: not within 5 s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestForwardThroughTheHub(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	inst, err := localhub.Start(ctx, localhub.Config{})
	if err != nil {
		t.Fatal(err)
	}
	defer inst.Close()
	if _, err := inst.AttachLocalNode(ctx, "svc", echoFacet()); err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var desk *nd.Node
	o := &opened{}
	fb := nd.NewFacet("desktop", "1.0.0")
	forward.Add(fb, fb.Service("Desktop"), func() *nd.Node { mu.Lock(); defer mu.Unlock(); return desk }, o.open)
	n, err := inst.AttachLocalNode(ctx, "desktop", fb.MustBuild())
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	desk = n
	mu.Unlock()
	if err := inst.AllowCalls(ctx, "desktop"); err != nil {
		t.Fatal(err)
	}
	wait(t, "the desktop node sees svc", func() bool { return n.Session() != nil && n.Session().PeerFacet("svc") != nil })
	cli := client(t, ctx, inst)
	wait(t, "the window sees desktop", func() bool { return cli.Session().PeerFacet("desktop") != nil })

	open := func(port string) (*session.ClientCall, string) {
		t.Helper()
		fctx, fcancel := context.WithCancel(ctx)
		t.Cleanup(fcancel)
		in := value.Struct{0: "svc", 1: "Net.connect", 2: map[string]any{"port": port}, 5: "full address:s:{address}\r\n", 6: "x.rdp"}
		cc, err := cli.Open(fctx, "desktop", "Desktop.forward", in, nil)
		if err != nil {
			t.Fatal(err)
		}
		ev, err := cc.Recv(ctx)
		if err != nil {
			t.Fatal(err)
		}
		e := ev.(value.Struct)
		if e[0] != "listening" {
			t.Fatalf("first event: %v", e)
		}
		return cc, e[1].(string)
	}

	cc, addr := open("7")
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	_ = c.SetDeadline(time.Now().Add(10 * time.Second))
	if _, err := io.WriteString(c, "through the hub\n"); err != nil {
		t.Fatal(err)
	}
	if l, err := bufio.NewReader(c).ReadString('\n'); err != nil || l != "THROUGH THE HUB\n" {
		t.Fatalf("read %q %v", l, err)
	}
	_ = c.Close()
	if ev, err := cc.Recv(ctx); err != nil || ev.(value.Struct)[0] != "opened" {
		t.Fatalf("event: %v %v", ev, err)
	}
	// The .rdp file was written with the address and opened.
	o.mu.Lock()
	if len(o.targets) != 1 || !strings.HasSuffix(o.targets[0], "x.rdp") {
		t.Fatalf("opened %v", o.targets)
	}
	o.mu.Unlock()
	// Cancelling the call stops the forward.
	_ = cc.Cancel(status.Cancelled)
	wait(t, "the listener closes", func() bool {
		c, err := net.DialTimeout("tcp", addr, time.Second)
		if err == nil {
			_ = c.Close()
		}
		return err != nil
	})

	// The node's refusal reaches the window as an event, and the window
	// may not listen beyond the loopback.
	cc, addr = open("8")
	c, err = net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, c)
	_ = c.Close()
	for {
		ev, err := cc.Recv(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if e := ev.(value.Struct); e[0] == "failed" {
			if !strings.Contains(e[2].(string), "not port 7") {
				t.Fatalf("failed: %v", e)
			}
			break
		}
	}
	bad, err := cli.Open(ctx, "desktop", "Desktop.forward", value.Struct{0: "svc", 1: "Net.connect", 2: map[string]any{"port": "7"}, 3: "0.0.0.0:0"}, nil)
	if err == nil {
		_, err = bad.Recv(ctx)
	}
	if session.Code(err) != status.InvalidArgument {
		t.Fatalf("listening on every address: %v", err)
	}
	// What the caller asks to open is refused before anything listens, and nothing is opened.
	o.mu.Lock()
	before := len(o.targets)
	o.mu.Unlock()
	for name, in := range map[string]value.Struct{
		"a file: URL":         {0: "svc", 1: "Net.connect", 2: map[string]any{"port": "7"}, 4: "file:///etc/passwd"},
		"a program as a file": {0: "svc", 1: "Net.connect", 2: map[string]any{"port": "7"}, 5: "#!/bin/sh\n", 6: "x.sh"},
	} {
		bad, err := cli.Open(ctx, "desktop", "Desktop.forward", in, nil)
		if err == nil {
			_, err = bad.Recv(ctx)
		}
		if session.Code(err) != status.InvalidArgument {
			t.Fatalf("%s: %v", name, err)
		}
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if len(o.targets) != before {
		t.Fatalf("opened %v", o.targets[before:])
	}
}

func TestInput(t *testing.T) {
	f := &echoFacet().Def
	in, err := forward.Input(f, "Net.connect", map[string]string{"port": "3389"})
	if err != nil || in[0] != uint64(3389) || in[1] != value.Token(1) {
		t.Fatalf("input %v %v", in, err)
	}
	for _, args := range []map[string]string{{"port": "x"}, {"nope": "1"}} {
		if _, err := forward.Input(f, "Net.connect", args); err == nil {
			t.Errorf("%v was taken", args)
		}
	}
}
