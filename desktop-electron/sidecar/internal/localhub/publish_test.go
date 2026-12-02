package localhub

import (
	"io"
	"log/slog"
	"os"
	"testing"

	"github.com/aiviarium/sparrow/go/client"
)

func TestPublishLocalHubWritesAndRemovesDescription(t *testing.T) {
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	stop := publishLocalHub(&client.LocalHub{Web: "https://electron", PID: os.Getpid(), App: "electron"}, log)
	h, err := client.ReadLocalHub()
	if err != nil || h.App != "electron" || h.Web != "https://electron" {
		t.Fatalf("ReadLocalHub = %+v, %v", h, err)
	}
	stop()
	if _, err := client.ReadLocalHub(); err == nil {
		t.Fatal("description remained after stop")
	}
}
