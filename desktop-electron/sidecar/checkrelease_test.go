package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"

	"github.com/aiviarium/sparrow/go/hybridsig"
	"github.com/aiviarium/sparrow/go/releasesig"
)

// checkRelease answers a missing SHA256SUMS.sig with a warning, and one no embedded key made with an error.
func TestCheckRelease(t *testing.T) {
	sums := "abababababababababababababababababababababababababababababababab  crow-desktop-1.0.0-linux-x64.AppImage\n"
	key, err := hybridsig.GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := releasesig.Sign(key, []byte(sums))
	if err != nil {
		t.Fatal(err)
	}
	str := func(b []byte) *string { s := string(b); return &s }
	for _, tc := range []struct {
		name    string
		sig     *string
		wantErr string
		warning bool
	}{
		{name: "none", warning: true},
		{name: "another key", sig: str(foreign), wantErr: "bad release signature"},
		{name: "malformed", sig: str([]byte("nonsense\n")), wantErr: "bad release signature"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			d := newDaemon(context.Background(), &wire{enc: json.NewEncoder(&out)}, slog.Default())
			d.handleCheckRelease(inMsg{ID: 7, Sums: sums, Sig: tc.sig})
			var reply struct {
				ID     int64
				Result struct {
					Signed  bool
					Warning string
				}
				Error string
			}
			if err := json.Unmarshal(out.Bytes(), &reply); err != nil {
				t.Fatal(err)
			}
			if reply.ID != 7 || tc.wantErr == "" && reply.Error != "" || !strings.Contains(reply.Error, tc.wantErr) {
				t.Fatalf("reply %+v, want error %q", reply, tc.wantErr)
			}
			if (reply.Result.Warning != "") != tc.warning || reply.Result.Signed {
				t.Fatalf("result %+v", reply.Result)
			}
		})
	}
}
