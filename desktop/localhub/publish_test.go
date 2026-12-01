package localhub

import (
	"io"
	"log/slog"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/client"
)

// The slim app waits while the primary app holds the description and takes over once it is gone; the primary app
// always takes it.
func TestPublishYieldsToThePrimaryApp(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("HOME", t.TempDir()) // macOS: os.UserConfigDir is under HOME
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	var otherAlive atomic.Bool
	otherAlive.Store(true)
	const other = 1 << 30
	was := processAlive
	processAlive = func(pid int) bool { return pid == other && otherAlive.Load() }
	t.Cleanup(func() { processAlive = was })

	if err := client.WriteLocalHub(&client.LocalHub{Web: "https://electron", PID: other, App: "electron"}); err != nil {
		t.Fatal(err)
	}
	me := os.Getpid()
	stop := publishLocalHub(&client.LocalHub{Web: "https://wails", PID: me, App: "wails"}, true, 10*time.Millisecond, log)
	defer stop()
	time.Sleep(50 * time.Millisecond)
	if h, _ := client.ReadLocalHub(); h == nil || h.App != "electron" {
		t.Fatalf("the slim app took the description from a running primary app: %+v", h)
	}
	otherAlive.Store(false) // the primary app quit without cleaning up
	for deadline := time.Now().Add(2 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		if h, _ := client.ReadLocalHub(); h != nil && h.App == "wails" && h.PID == me {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the slim app never took over")
		}
	}

	// The primary app starts again: it takes the description, and the slim app leaves it alone and does not remove it.
	otherAlive.Store(true)
	if err := client.WriteLocalHub(&client.LocalHub{Web: "https://electron", PID: other, App: "electron"}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(50 * time.Millisecond)
	stop()
	if h, _ := client.ReadLocalHub(); h == nil || h.App != "electron" {
		t.Fatalf("after the slim app stopped: %+v", h)
	}

	// The primary app overwrites whatever is there and removes its own on stop.
	stopP := publishLocalHub(&client.LocalHub{Web: "https://electron2", PID: me, App: "electron"}, false, time.Hour, log)
	if h, _ := client.ReadLocalHub(); h == nil || h.Web != "https://electron2" {
		t.Fatalf("the primary app did not publish: %+v", h)
	}
	stopP()
	if _, err := client.ReadLocalHub(); err == nil {
		t.Fatal("the description stayed after the primary app stopped")
	}
}
