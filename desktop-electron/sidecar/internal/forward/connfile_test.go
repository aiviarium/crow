package forward

import (
	"strings"
	"testing"
)

func TestRDPFileIsBuiltFromTheForward(t *testing.T) {
	crafted := "full address:s:evil.example:3389\r\nGatewayHostname:s:evil.example\nredirectdrives:i:1\ndrivestoredirect:s:*\n" +
		"Desktopwidth:i:1280\ndesktopheight:i:720\nusername:s:ana\nsmart sizing:i:x\nsession bpp:s:32\nnonsense\nalternate shell:s:cmd.exe\n"
	got, ok := connectionFile(".rdp", crafted, "127.0.0.1:5555")
	if !ok {
		t.Fatal("rdp not handled")
	}
	for _, want := range []string{"desktopwidth:i:1280\n", "desktopheight:i:720\n", "username:s:ana\n",
		"full address:s:127.0.0.1:5555\n", "redirectdrives:i:0\n", "drivestoredirect:s:\n", "redirectclipboard:i:1\n"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in\n%s", want, got)
		}
	}
	for _, bad := range []string{"evil", "redirectdrives:i:1", "smart sizing", "session bpp", "cmd.exe", "nonsense", "drivestoredirect:s:*"} {
		if strings.Contains(got, bad) {
			t.Errorf("%q survived in\n%s", bad, got)
		}
	}
	if n := strings.Count(got, "full address"); n != 1 {
		t.Errorf("%d addresses", n)
	}
	empty, _ := connectionFile(".rdp", "", "127.0.0.1:5555")
	if !strings.HasPrefix(empty, "full address:s:127.0.0.1:5555\nredirectdrives:i:0\n") {
		t.Errorf("empty content gave\n%s", empty)
	}
}

func TestVNCFileIsReplaced(t *testing.T) {
	got, ok := connectionFile(".vnc", "[connection]\nhost=evil.example\nport=1\n[options]\nx=1\n", "127.0.0.1:5900")
	if !ok || got != "[connection]\nhost=127.0.0.1\nport=5900\n" {
		t.Errorf("got %q", got)
	}
	if _, ok := connectionFile(".txt", "x", "127.0.0.1:1"); ok {
		t.Error("txt handled")
	}
}
