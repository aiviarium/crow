// Command sparrow-electron-sidecar is the Go side of the Electron shell for Sparrow desktop. It runs the same
// core.App as the Wails app (embedded hub, peers, OIDC, saved hubs, settings, connect links), serves the web client
// on loopback and speaks newline-delimited JSON with the Electron main process on stdin and stdout:
//
//	stdout  {"type":"ready","url":"http://127.0.0.1:port/","methods":[...]}   once, when the page can load
//	        {"type":"result","id":1,"result":...} or {"type":"result","id":1,"error":"..."}
//	        {"type":"event","name":"sparrow:link","data":...}                  core.App events
//	        {"type":"shell","op":"openURL"|"reload"|"show","url":"..."}       core.Shell requests
//	stdin   {"type":"call","id":1,"method":"HubConfig","args":[...]}
//	        {"type":"link","uri":"sparrow://..."}                              a link from a second launch
//	        {"type":"shutdown"}                                                 or EOF
//
// Logs go to stderr. Only the process that started the sidecar holds its pipes, so the bindings need no token.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/helightdev/crow/desktop/core"
	"github.com/helightdev/crow/desktop/webdist"
)

// shippedRoutes lists how this build may reach a remote hub, see core.ShippedRoutes. A distribution narrows it with
// -ldflags "-X main.shippedRoutes=direct".
var shippedRoutes = "direct,local"

// configDirName is this shell's directory under the user's config directory. It is never the Wails app's.
const configDirName = "sparrow-desktop-electron"

type inMsg struct {
	Type   string            `json:"type"`
	ID     int64             `json:"id,omitempty"`
	Method string            `json:"method,omitempty"`
	Args   []json.RawMessage `json:"args,omitempty"`
	URI    string            `json:"uri,omitempty"`
}

// wire writes messages to the main process, one JSON object per line.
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

// electronShell is core.Shell over the wire: the main process opens the browser and drives the window.
type electronShell struct{ w *wire }

func (s electronShell) OpenURL(u string) error {
	if !strings.HasPrefix(u, "https://") && !strings.HasPrefix(u, "http://") {
		return fmt.Errorf("refusing to open %q", u)
	}
	s.w.send(map[string]any{"type": "shell", "op": "openURL", "url": u})
	return nil
}
func (s electronShell) Emit(name string, data any) {
	s.w.send(map[string]any{"type": "event", "name": name, "data": data})
}
func (s electronShell) ReloadApp()  { s.w.send(map[string]any{"type": "shell", "op": "reload"}) }
func (s electronShell) ShowWindow() { s.w.send(map[string]any{"type": "shell", "op": "show"}) }

func main() {
	var flags core.CLIFlags
	var listen, webDir string
	flag.StringVar(&flags.ConfigPath, "config", "", "path to the config JSON (default: ~/.config/"+configDirName+"/sparrow/config.json)")
	flag.StringVar(&flags.HubURL, "hub", "", "connect directly to a remote Sparrow hub HTTP base URL")
	flag.StringVar(&flags.Token, "token", "", "bearer token for -hub")
	flag.StringVar(&flags.RootKey, "root-key", "", "hex-encoded 32-byte Ed25519 root public key for signed web.modules")
	flag.BoolVar(&flags.Recovery, "recovery", false, "start on the embedded hub with the stock UI and no shell modules")
	flag.BoolVar(&flags.NoPublish, "no-publish", false, "do not publish the embedded hub for local programs")
	flag.StringVar(&listen, "listen", "127.0.0.1:0", "loopback address to serve the web client on; falls back to a free port when taken")
	flag.StringVar(&webDir, "web-dir", "", "serve the web client from this directory instead of the embedded one (development)")
	flag.Parse()
	flags.ConnectURI = connectURIArg(flag.Args())
	if flags.ConfigPath == "" {
		// Never fall back to SPARROW_DESKTOP_CONFIG or ~/.config/sparrow-desktop: that is the Wails app's.
		dir, err := os.UserConfigDir()
		if err != nil {
			fatal("no config directory: %v", err)
		}
		flags.ConfigPath = filepath.Join(dir, configDirName, "sparrow", "config.json")
	}
	flags.DefaultConfigDir = configDirName
	// The primary app: its hub is the one local programs find (client.LocalHubPath), also when the slim Wails app
	// runs too; Wails yields to it.
	flags.PublishAs = "electron"

	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo})))
	core.ShippedRoutes = shippedRoutes

	out := &wire{enc: json.NewEncoder(os.Stdout)}
	app := core.NewApp(flags)
	ctl := core.Control(app)
	ctl.SetShell(electronShell{out})
	disp := newDispatcher(app)

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	ctl.Startup(ctx)
	if app.HubConfig().Local.BaseURL == "" {
		fatal("the embedded hub did not start")
	}

	ln, err := net.Listen("tcp", listen)
	if err != nil {
		slog.Warn("sidecar: preferred address taken, using a free port", "addr", listen, "err", err)
		ln, err = net.Listen("tcp", "127.0.0.1:0")
	}
	if err != nil {
		fatal("listen: %v", err)
	}
	if ip := ln.Addr().(*net.TCPAddr).IP; !ip.IsLoopback() {
		fatal("refusing to serve on non-loopback address %s", ln.Addr())
	}
	web := webdist.FS()
	if webDir != "" {
		if _, err := os.Stat(filepath.Join(webDir, "index.html")); err != nil {
			fatal("-web-dir: %v", err)
		}
		slog.Info("sidecar: serving the web client from disk", "dir", webDir)
		web = os.DirFS(webDir)
	}
	srv := &http.Server{Handler: webHandler(web, webDir != ""), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("sidecar: web server stopped", "err", err)
		}
	}()

	out.send(map[string]any{"type": "ready", "url": "http://" + ln.Addr().String() + "/", "methods": disp.Names()})

	done := make(chan struct{})
	go func() {
		readLoop(os.Stdin, out, disp, ctl)
		close(done)
	}()
	select {
	case <-ctx.Done():
	case <-done:
	}
	shutCtx, shutCancel := context.WithTimeout(context.Background(), 3*time.Second)
	_ = srv.Shutdown(shutCtx)
	shutCancel()
	ctl.Shutdown()
}

// readLoop handles messages from the main process until shutdown or EOF. Calls run concurrently, since some wait
// for the person (StartOIDCLogin waits for the browser sign-in).
func readLoop(r *os.File, out *wire, disp *dispatcher, ctl core.Lifecycle) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 16*1024*1024)
	for sc.Scan() {
		var m inMsg
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			slog.Warn("sidecar: bad message", "err", err)
			continue
		}
		switch m.Type {
		case "call":
			go func(m inMsg) {
				res, err := disp.Call(m.Method, m.Args)
				msg := map[string]any{"type": "result", "id": m.ID}
				if err != nil {
					msg["error"] = err.Error()
				} else {
					msg["result"] = res
				}
				out.send(msg)
			}(m)
		case "link":
			go ctl.OpenLink(m.URI)
		case "shutdown":
			return
		}
	}
}

// connectURIArg returns the first sparrow:// argument, or "".
func connectURIArg(args []string) string {
	for _, arg := range args {
		if s := strings.TrimSpace(arg); strings.HasPrefix(s, "sparrow://") {
			return s
		}
	}
	return ""
}

func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "sparrow-electron-sidecar: "+format+"\n", args...)
	os.Exit(1)
}
