package forward

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenedURLs(t *testing.T) {
	for _, u := range []string{
		"http://{address}/", "https://{host}:{port}/path?q=1", "https://hub.example.com", "mailto:a@example.com", "mailto:a@example.com?subject=hi&CC=b@example.com&body=x", "HTTPS://hub.example.com/",
	} {
		if err := checkOpen(Request{OpenURL: u}); err != nil {
			t.Errorf("%s: %v", u, err)
		}
	}
	for _, u := range []string{
		"file:///etc/passwd", "smb://host/share", "ms-msdt:/id", "javascript:alert(1)", "data:text/html,x", "rdp://{address}",
		"vnc://{address}", "ssh://host", "{address}", "/etc/passwd", "-o /bin/sh", "http://", "https:///path",
		"https://hub.example.com/ with space", "https://hub.example.com/\nfile:///x", "http://a\x00b/", "mailto:a@example.com?attach=/etc/passwd",
		"mailto:a@example.com?subject=x&Attachment=file:///etc/passwd", "mailto:a@example.com?x=%zz",
	} {
		if err := checkOpen(Request{OpenURL: u}); err == nil {
			t.Errorf("%q was accepted", u)
		}
	}
}

func TestOpenedFiles(t *testing.T) {
	for _, n := range []string{"", "x.rdp", "session.VNC", "notes.txt", "report-1_final.pdf", "a.b.png", "clip.mp4"} {
		if err := checkOpen(Request{OpenFile: "x", OpenFileName: n}); err != nil {
			t.Errorf("%q: %v", n, err)
		}
	}
	for _, n := range []string{
		"x.desktop", "x.sh", "x.exe", "x.bat", "x.cmd", "x.lnk", "x.jar", "x.app", "x.command", "x.ps1", "x.msi", "x.html",
		"x.svg", "x.py", "x.url", "x.scr", "x.reg", "noextension", "x.rdp.exe", "x.exe.txt.", "x.exe.", "x.exe ", "x.txt:evil.exe",
		".bashrc", "../x.txt", "dir/x.txt", `dir\x.txt`, "x\x00.txt", "x .txt", strings.Repeat("a", maxFileName) + ".txt",
	} {
		if err := checkOpen(Request{OpenFile: "x", OpenFileName: n}); err == nil {
			t.Errorf("%q was accepted", n)
		}
	}
}

// launch opens the file it wrote, as a plain file in a private folder, and opens nothing else.
func TestLaunchWritesAPlainFile(t *testing.T) {
	var got []string
	open := func(p string) error { got = append(got, p); return nil }
	if err := launch(Request{OpenFile: "full address:s:{address}\r\n", OpenFileName: "x.rdp"}, "127.0.0.1:4000", open); err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || filepath.Base(got[0]) != "x.rdp" {
		t.Fatalf("opened %v", got)
	}
	defer os.RemoveAll(filepath.Dir(got[0]))
	fi, err := os.Stat(got[0])
	if err != nil {
		t.Fatal(err)
	}
	if fi.Mode().Perm()&0o111 != 0 || fi.Mode().Perm()&0o077 != 0 {
		t.Fatalf("the file is %v, want private and not executable", fi.Mode())
	}
	if b, _ := os.ReadFile(got[0]); !strings.HasPrefix(string(b), "full address:s:127.0.0.1:4000\n") {
		t.Fatalf("the file holds %q", b)
	}
	// What launch refuses is not opened, whatever Serve checked before.
	got = nil
	for _, r := range []Request{{OpenFile: "#!/bin/sh\n", OpenFileName: "x.sh"}, {OpenURL: "file:///etc/passwd"}, {OpenURL: "{address}"}} {
		if err := launch(r, "127.0.0.1:4000", open); err == nil {
			t.Errorf("%+v was launched", r)
		}
	}
	if len(got) != 0 {
		t.Fatalf("opened %v", got)
	}
}
