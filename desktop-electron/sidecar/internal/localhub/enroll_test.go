package localhub

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/client"
	nd "github.com/aiviarium/sparrow/go/node"
)

// A program joins the local hub by enrollment with a token, and stays a node
// across a restart of the hub.
func TestLocalEnrollment(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	data := t.TempDir()
	inst, err := Start(ctx, Config{DataDir: data})
	if err != nil {
		t.Fatal(err)
	}
	tok, _, err := inst.Hub.MintEnrollToken("", nil, 5, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	j := &client.Join{Link: &client.NodeLink{URL: inst.Info.WebSocket, ID: "tool", Enroll: tok},
		KeyPath: filepath.Join(dir, "key"), CredentialPath: filepath.Join(dir, "cred")}
	auth, err := j.Auth(ctx)
	if err != nil {
		t.Fatal(err)
	}
	dial := func(ws string) {
		t.Helper()
		n := nd.New(nd.Options{ID: "tool", Auth: auth})
		if err := n.Dial(ctx, ws, nd.DialOptions{}); err != nil {
			t.Fatalf("dial in: %v", err)
		}
		n.Close()
	}
	dial(inst.Info.WebSocket)
	inst.Close()

	inst2, err := Start(ctx, Config{DataDir: data})
	if err != nil {
		t.Fatal(err)
	}
	defer inst2.Close()
	dial(inst2.Info.WebSocket)
}
