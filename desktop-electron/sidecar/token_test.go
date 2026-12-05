package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/aiviarium/sparrow/go/client"
)

// The app says whether a failed token request ended the sign-in. Only that makes the link sign out; any other
// failure reaches the link as an error that it retries.
func TestTokenRequestFailureKinds(t *testing.T) {
	var out bytes.Buffer
	d := newDaemon(context.Background(), &wire{enc: json.NewEncoder(&out)}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	ask := func(reply inMsg) error {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		errc := make(chan error, 1)
		go func() {
			_, err := d.requestToken(ctx, "acme", false)
			errc <- err
		}()
		// The request goes out as soon as it is registered; answer it.
		for {
			d.tokMu.Lock()
			var id int64
			for k := range d.tokWait {
				id = k
			}
			d.tokMu.Unlock()
			if id != 0 {
				reply.ReqID = id
				d.handleTokenResponse(reply)
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal("the token request was never made")
			case <-time.After(time.Millisecond):
			}
		}
		return <-errc
	}
	if err := ask(inMsg{Error: "the sign-in has ended", SignedOut: true}); !client.IsAuth(err) || !errors.Is(err, client.ErrSignedOut) {
		t.Fatalf("a sign-in that has ended: %v, want signed out", err)
	}
	if err := ask(inMsg{Error: "oidc discovery failed: HTTP 503"}); err == nil || client.IsAuth(err) {
		t.Fatalf("a provider that is down: %v, want a transient error", err)
	}
}
