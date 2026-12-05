// Package forward lets the window reach a TCP service through the hub:
// Desktop.forward listens on this computer's loopback and joins each
// connection to a byte-stream method of a facet the hub offers, such as
// a port forward a node serves, then opens a URL or a file with the
// system's handler (a browser, an RDP or VNC client) pointed at it.
//
// The forward lasts as long as the Desktop.forward call: its output is a
// stream of events, and cancelling the call stops the forward. Every
// connection's call carries that call's context, so the hub
// checks the window's principal as well as the desktop node's.
package forward

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/cbor"
	nd "github.com/aiviarium/sparrow/go/node"
	"github.com/aiviarium/sparrow/go/schema"
	"github.com/aiviarium/sparrow/go/session"
	"github.com/aiviarium/sparrow/go/status"
	"github.com/aiviarium/sparrow/go/value"
	"github.com/aiviarium/sparrow/go/wire"
)

// Request is a forward to set up.
type Request struct {
	// Facet and Method name a method whose input is a struct with one
	// byte-stream field, which carries what the local side sends, and
	// whose output is a byte stream, what comes back.
	Facet, Method string
	// Args are the input's other fields by name, as text: numbers in
	// decimal, booleans as true or false.
	Args map[string]string
	// Listen is the local address; 127.0.0.1:0 when empty. Only loopback
	// addresses are taken.
	Listen string
	// OpenURL is opened once the forward listens, OpenFile written to a
	// private folder as OpenFileName and opened, with {address}, {host}
	// and {port} replaced in either (.rdp and .vnc files are built by the
	// sidecar from the address, see connectionFile). Only http, https and mailto URLs are
	// opened, and only files of the types in fileTypes (open.go).
	OpenURL, OpenFile, OpenFileName string
}

// Event is what happened to a forward.
type Event struct {
	// Kind is listening, opened, closed or failed.
	Kind, Address, Message string
}

// Opener opens a URL or a file with the system's handler.
type Opener func(target string) error

// SystemOpener is xdg-open, open or the Windows shell.
func SystemOpener(target string) error {
	var c *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		c = exec.Command("open", target)
	case "windows":
		c = exec.Command("rundll32", "url.dll,FileProtocolHandler", target)
	default:
		c = exec.Command("xdg-open", target)
	}
	if err := c.Start(); err != nil {
		return err
	}
	go func() { _ = c.Wait() }()
	return nil
}

// Input builds the method's input from its facet's schema: args by name,
// and the byte-stream field as token 1.
func Input(f *schema.Facet, method string, args map[string]string) (value.Struct, error) {
	m, err := nd.MethodByName(f, method)
	if err != nil {
		return nil, err
	}
	if m.Output.Kind != schema.RefByteStream {
		return nil, fmt.Errorf("forward: %s does not answer a byte stream", method)
	}
	if m.Input.Kind != schema.RefNamed {
		return nil, fmt.Errorf("forward: %s does not take a struct", method)
	}
	td := f.Type(m.Input.ID)
	if td == nil || td.Kind != schema.KindStruct {
		return nil, fmt.Errorf("forward: %s does not take a struct", method)
	}
	out := value.Struct{}
	streams := 0
	used := map[string]bool{}
	for _, fd := range td.Fields {
		if fd.Removed() {
			continue
		}
		if fd.Type.Kind == schema.RefByteStream {
			out[fd.Tag] = value.Token(1)
			streams++
			continue
		}
		s, ok := args[fd.Name]
		if !ok {
			continue
		}
		used[fd.Name] = true
		t := fd.Type
		if t.Kind == schema.RefOptional {
			t = *t.Elem
		}
		v, err := parse(t, s)
		if err != nil {
			return nil, fmt.Errorf("forward: %s: %w", fd.Name, err)
		}
		out[fd.Tag] = v
	}
	if streams != 1 {
		return nil, fmt.Errorf("forward: %s takes %d byte streams, not one", method, streams)
	}
	for k := range args {
		if !used[k] {
			return nil, fmt.Errorf("forward: %s takes no field %s", method, k)
		}
	}
	return out, nil
}

func parse(t schema.TypeRef, s string) (any, error) {
	if t.Kind != schema.RefNamed {
		return nil, errors.New("only text, numbers and booleans can be given")
	}
	switch t.ID {
	case schema.TypeString:
		return s, nil
	case schema.TypeUint:
		return strconv.ParseUint(s, 10, 64)
	case schema.TypeInt:
		return strconv.ParseInt(s, 10, 64)
	case schema.TypeBool:
		return strconv.ParseBool(s)
	}
	return nil, errors.New("only text, numbers and booleans can be given")
}

// Serve runs a forward for the call in: it listens, opens what req asks,
// and joins each connection to the method through n until ctx ends.
// emit hears of each event.
func Serve(ctx context.Context, n *nd.Node, in *session.ServerCall, req Request, open Opener, emit func(Event) error) error {
	s := n.Session()
	if s == nil {
		return errors.New("forward: not connected to the hub")
	}
	f := s.PeerFacet(req.Facet)
	if f == nil {
		return &session.Error{Code: status.NotFound, Message: "forward: the hub offers no facet " + req.Facet}
	}
	input, err := Input(f, req.Method, req.Args)
	if err != nil {
		return &session.Error{Code: status.InvalidArgument, Message: err.Error()}
	}
	if err := checkOpen(req); err != nil {
		return &session.Error{Code: status.InvalidArgument, Message: err.Error()}
	}
	addr := req.Listen
	if addr == "" {
		addr = "127.0.0.1:0"
	}
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return &session.Error{Code: status.InvalidArgument, Message: "forward: " + err.Error()}
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return &session.Error{Code: status.InvalidArgument, Message: "forward: it listens on the loopback only, not " + host}
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	defer ln.Close()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		<-ctx.Done()
		_ = ln.Close()
	}()
	var mu sync.Mutex
	send := func(e Event) {
		mu.Lock()
		defer mu.Unlock()
		if emit(e) != nil {
			cancel()
		}
	}
	local := ln.Addr().String()
	send(Event{Kind: "listening", Address: local})
	if err := launch(req, local, open); err != nil {
		send(Event{Kind: "failed", Address: local, Message: "open: " + err.Error()})
	}
	var wg sync.WaitGroup
	defer wg.Wait()
	for {
		c, err := ln.Accept()
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
				return nil
			}
			return err
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			peer := c.RemoteAddr().String()
			send(Event{Kind: "opened", Address: peer})
			if err := join(ctx, n, in, req.Facet, req.Method, input, c); err != nil && ctx.Err() == nil {
				send(Event{Kind: "failed", Address: peer, Message: err.Error()})
				return
			}
			send(Event{Kind: "closed", Address: peer})
		}()
	}
}

func launch(req Request, addr string, open Opener) error {
	host, port, _ := net.SplitHostPort(addr)
	r := strings.NewReplacer("{address}", addr, "{host}", host, "{port}", port)
	switch {
	case req.OpenFile != "":
		name, err := safeFileName(req.OpenFileName)
		if err != nil {
			return err
		}
		dir, err := os.MkdirTemp("", "sparrow-forward-")
		if err != nil {
			return err
		}
		p := filepath.Join(dir, name)
		content := r.Replace(req.OpenFile)
		if c, ok := connectionFile(strings.ToLower(filepath.Ext(name)), req.OpenFile, addr); ok {
			content = c
		}
		if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
			return err
		}
		// The handler reads it after a moment; it goes with the folder
		// when the system clears its temporary files.
		return open(p)
	case req.OpenURL != "":
		target := r.Replace(req.OpenURL)
		if err := checkURL(target); err != nil {
			return err
		}
		return open(target)
	}
	return nil
}

// join is one connection: a call of the method, with the context of the
// call in, joined to c both ways.
func join(ctx context.Context, n *nd.Node, in *session.ServerCall, facet, method string, input value.Struct, c net.Conn) error {
	defer c.Close()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	o := &session.CallOptions{Metadata: wire.Metadata{}}
	if cc, ok := in.CallContext(); ok {
		o.Metadata.SetContext(cc)
	}
	cc, err := n.Open(ctx, facet, method, input, o)
	if err != nil {
		return err
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		w := cc.Writer(ctx, 1)
		if _, err := io.Copy(w, c); err == nil {
			_ = w.Close()
		}
	}()
	_, err = io.Copy(c, cc.Reader(0))
	if tc, ok := c.(*net.TCPConn); ok && err == nil {
		_ = tc.CloseWrite()
	}
	cancel()
	_ = c.SetDeadline(time.Now())
	<-done
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, context.Canceled) {
		return err
	}
	return nil
}

// The fields of ForwardRequest and ForwardEvent, by tag.
const (
	reqFacet = iota
	reqMethod
	reqArgs
	reqListen
	reqOpenURL
	reqOpenFile
	reqOpenFileName
)

const (
	evKind = iota
	evAddress
	evMessage
)

// Add defines Desktop.forward on a service of the desktop's facet. n is
// the node the facet is on, once it is attached; the hub must let it call
// (localhub's AllowCalls).
func Add(fb *nd.FacetBuilder, svc *nd.ServiceBuilder, n func() *nd.Node, open Opener) {
	req := fb.Struct("ForwardRequest",
		nd.Field("facet", nd.String),
		nd.Field("method", nd.String),
		nd.Field("args", nd.Map(nd.String, nd.String)),
		nd.OptionalField("listen", nd.String),
		nd.OptionalField("openUrl", nd.String),
		nd.OptionalField("openFile", nd.String),
		nd.OptionalField("openFileName", nd.String))
	ev := fb.Struct("ForwardEvent",
		nd.Field("kind", nd.String),
		nd.Field("address", nd.String),
		nd.OptionalField("message", nd.String))
	svc.Method("forward", req, nd.Stream(ev), func(ctx context.Context, c *session.ServerCall) (any, error) {
		in, err := c.Input()
		if err != nil {
			return nil, err
		}
		node := n()
		if node == nil {
			return nil, &session.Error{Code: status.Unavailable, Message: "forward: the desktop node is not attached"}
		}
		err = Serve(ctx, node, c, readRequest(in), open, func(e Event) error {
			out := value.Struct{evKind: e.Kind, evAddress: e.Address}
			if e.Message != "" {
				out[evMessage] = e.Message
			}
			return c.Send(ctx, out)
		})
		return nil, err
	})
}

func readRequest(in any) Request {
	s, _ := in.(value.Struct)
	str := func(tag uint64) string { v, _ := s[tag].(string); return v }
	r := Request{Facet: str(reqFacet), Method: str(reqMethod), Listen: str(reqListen), OpenURL: str(reqOpenURL),
		OpenFile: str(reqOpenFile), OpenFileName: str(reqOpenFileName), Args: map[string]string{}}
	m, _ := s[reqArgs].(cbor.Map)
	for _, p := range m {
		k, _ := p.Key.(string)
		v, _ := p.Value.(string)
		r.Args[k] = v
	}
	return r
}
