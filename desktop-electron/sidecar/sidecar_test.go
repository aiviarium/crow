package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/helightdev/crow/desktop/core"
)

type fake struct{}

func (fake) Echo(s string, n int) string { return strings.Repeat(s, n) }
func (fake) Fail() error                 { return errors.New("sign-in cancelled") }
func (fake) Both(ok bool) (map[string]int, error) {
	if !ok {
		return nil, errors.New("no")
	}
	return map[string]int{"a": 1}, nil
}
func (fake) Nothing()     {}
func (fake) Boom() string { panic("bad") }

func TestDispatcher(t *testing.T) {
	d := newDispatcher(fake{})
	raw := func(vs ...any) []json.RawMessage {
		var out []json.RawMessage
		for _, v := range vs {
			b, _ := json.Marshal(v)
			out = append(out, b)
		}
		return out
	}
	if got, err := d.Call("Echo", raw("ab", 2)); err != nil || got != "abab" {
		t.Fatalf("Echo: %v %v", got, err)
	}
	if _, err := d.Call("Fail", nil); err == nil || err.Error() != "sign-in cancelled" {
		t.Fatalf("Fail: %v", err)
	}
	if got, err := d.Call("Both", raw(true)); err != nil || got.(map[string]int)["a"] != 1 {
		t.Fatalf("Both: %v %v", got, err)
	}
	if _, err := d.Call("Both", raw(false)); err == nil {
		t.Fatal("Both(false) did not fail")
	}
	if got, err := d.Call("Nothing", nil); err != nil || got != nil {
		t.Fatalf("Nothing: %v %v", got, err)
	}
	if _, err := d.Call("Boom", nil); err == nil || !strings.Contains(err.Error(), "panic") {
		t.Fatalf("Boom: %v", err)
	}
	if _, err := d.Call("Echo", raw("x")); err == nil {
		t.Fatal("wrong argument count accepted")
	}
	if _, err := d.Call("Missing", nil); err == nil {
		t.Fatal("unknown method accepted")
	}
}

// The page's bindings are the exported methods of core.App, and nothing that drives its lifecycle.
func TestCoreBindings(t *testing.T) {
	names := newDispatcher(core.NewApp(core.CLIFlags{})).Names()
	for _, want := range []string{"HubConfig", "DiscoverAuth", "StartOIDCLogin", "CancelOIDCLogin", "ReopenOIDCLogin",
		"WaitOIDCLogin", "ConsumeOIDCToken", "PendingConnectURI", "ParseConnectURI", "BuildConnectURI", "SaveRemote",
		"ClearRemote", "UpdateSettings", "RenameProfile", "RemovePeer", "SelectProfile", "SignOut", "EnterRecovery",
		"LeaveRecovery", "EscapeHotkey", "AccessToken", "AddUserLink", "DeleteProfile", "EnsureWTBridge",
		"UserLinkState", "UserLinkStates"} {
		if !slices.Contains(names, want) {
			t.Errorf("binding %s missing", want)
		}
	}
	for _, not := range []string{"Control", "Startup", "Shutdown", "OpenLink", "SetShell"} {
		if slices.Contains(names, not) {
			t.Errorf("%s must not be a binding", not)
		}
	}
}

func TestInlineScriptHashes(t *testing.T) {
	fsys := fstest.MapFS{"index.html": {Data: []byte(`<script type="importmap">{}</script><script src="/host.js"></script><script>a()</script>`)}}
	got := inlineScriptHashes(fsys, "index.html")
	// sha256("{}") and sha256("a()")
	want := []string{"'sha256-RBNvo1WzZ4oRRq0W9+hknpT7T8If536DEMBg9hyq/4o='", "'sha256-qVpDBgj7bpq5hMAcGp3AOc79J3Y1Z4HvySTwKrWDoy4='"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v", got)
	}
	if csp := contentSecurityPolicy(got); !strings.Contains(csp, "script-src 'self' blob: 'wasm-unsafe-eval' "+want[0]) || strings.Contains(csp, "'unsafe-eval'") || strings.Contains(csp, "script-src 'unsafe-inline'") {
		t.Fatalf("csp: %s", csp)
	}
}

// TestSidecarProtocol runs the sidecar binary the way the Electron main process does: ready line, a HubConfig call,
// the page and its host.js under the CSP, then shutdown on EOF.
func TestSidecarProtocol(t *testing.T) {
	if testing.Short() {
		t.Skip("builds and runs the sidecar")
	}
	dir := t.TempDir()
	bin := filepath.Join(dir, "sidecar")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}
	cfg := filepath.Join(dir, "cfg", "config.json")
	cmd := exec.Command(bin, "-config", cfg)
	cmd.Env = append(os.Environ(), "HOME="+dir, "XDG_CONFIG_HOME="+filepath.Join(dir, "xdg"))
	stdin, _ := cmd.StdinPipe()
	stdout, _ := cmd.StdoutPipe()
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill() }()
	lines := make(chan map[string]any, 16)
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
		case <-time.After(30 * time.Second):
			t.Fatal("timed out waiting for the sidecar")
		}
		return nil
	}
	ready := next()
	if ready["type"] != "ready" {
		t.Fatalf("first line %v", ready)
	}
	base := ready["url"].(string)
	if !strings.HasPrefix(base, "http://127.0.0.1:") {
		t.Fatalf("url %q", base)
	}

	_, _ = io.WriteString(stdin, `{"type":"call","id":7,"method":"HubConfig","args":[]}`+"\n")
	res := next()
	if res["type"] != "result" || res["id"].(float64) != 7 || res["error"] != nil {
		t.Fatalf("result %v", res)
	}
	boot := res["result"].(map[string]any)
	if boot["configPath"] != cfg {
		t.Fatalf("configPath %v", boot["configPath"])
	}
	if local := boot["local"].(map[string]any); !strings.HasPrefix(local["baseUrl"].(string), "http://127.0.0.1:") {
		t.Fatalf("local %v", local)
	}

	_, _ = io.WriteString(stdin, `{"type":"call","id":8,"method":"SelectProfile","args":["nope"]}`+"\n")
	if res := next(); res["error"] != `profile "nope" not found` {
		t.Fatalf("error result %v", res)
	}

	resp, err := http.Get(base)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if csp := resp.Header.Get("Content-Security-Policy"); !strings.Contains(csp, "default-src 'none'") || !strings.Contains(string(body), `src="/host.js"`) {
		t.Fatalf("page: csp=%q", csp)
	}
	resp, err = http.Get(base + "host.js")
	if err != nil {
		t.Fatal(err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(body), "sparrowElectron") {
		t.Fatal("host.js is not the Electron one")
	}

	_ = stdin.Close()
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	select {
	case <-exited:
	case <-time.After(10 * time.Second):
		t.Fatal("sidecar did not exit on EOF")
	}
}
