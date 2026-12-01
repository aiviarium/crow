package core

import (
	"reflect"
	"strings"
	"testing"
)

func TestConnectURIRoundTrip(t *testing.T) {
	rk1 := strings.Repeat("ab", 32)
	rk2 := strings.Repeat("01", 32)

	direct := ConnectTarget{
		Kind:     "connect",
		URL:      "https://hub.example.com",
		Name:     "Prod Hub",
		RootKeys: []string{rk1, rk2},
		Auth:     "oidc",
		Token:    "tok-123",
	}
	uri, err := FormatConnectURI(direct)
	if err != nil {
		t.Fatalf("FormatConnectURI(direct): %v", err)
	}
	got, err := ParseConnectURI(uri)
	if err != nil {
		t.Fatalf("ParseConnectURI(direct): %v", err)
	}
	if !reflect.DeepEqual(*got, direct) {
		t.Fatalf("direct round-trip mismatch:\ngot:  %+v\nwant: %+v", *got, direct)
	}

}

func TestConnectURIValidation(t *testing.T) {
	rk := strings.Repeat("aa", 32)
	cases := []struct {
		name string
		uri  string
	}{
		{"wrong scheme", "https://hub.example.com"},
		{"unknown kind", "sparrow://unknown?url=https://hub.example.com"},
		{"connect missing url", "sparrow://connect?name=foo"},
		{"connect non-http url", "sparrow://connect?url=ws://hub.example.com"},
		{"connect bad auth", "sparrow://connect?url=https://hub.example.com&auth=basic"},
		{"connect bad rk length", "sparrow://connect?url=https://hub.example.com&rk=abcd"},
		{"connect bad rk chars", "sparrow://connect?url=https://hub.example.com&rk=" + strings.Repeat("zz", 32)},
		{"peer missing cred", "sparrow://peer?id=a&url=https://hub:4433/sparrow/wt"},
		{"peer bad pin", "sparrow://peer?id=a&url=https://hub:4433/sparrow/wt&cred=s&pin=1234"},
		{"peer bad rk", "sparrow://peer?id=a&url=https://hub:4433/sparrow/wt&cred=s&rk=nothex"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := ParseConnectURI(tc.uri); err == nil {
				t.Fatalf("expected error for %q, got nil", tc.uri)
			}
		})
	}

	// Trailing slash normalization and uppercase hex lowercasing.
	got, err := ParseConnectURI("  sparrow://connect?url=https://hub.example.com///&rk=" + strings.ToUpper(rk) + "  ")
	if err != nil {
		t.Fatalf("ParseConnectURI valid: %v", err)
	}
	if got.URL != "https://hub.example.com" || len(got.RootKeys) != 1 || got.RootKeys[0] != rk {
		t.Fatalf("unexpected normalized target: %+v", got)
	}
}

func TestPeerLinksRefused(t *testing.T) {
	if _, err := ParseConnectURI("sparrow://peer?id=a&url=https://hub:4433/sparrow/wt&cred=s"); err == nil {
		t.Fatal("a sparrow://peer link was accepted")
	}
}
