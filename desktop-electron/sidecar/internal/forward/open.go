package forward

import (
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"strings"
)

// What a forward may ask the system to open. The request comes from a caller on the hub, such as a coding agent on
// a managed host, so what it names is checked as a web page's link is: a few schemes of URL, and files that are
// data for a viewer or a remote desktop client, never ones the system would run.

// urlSchemes are the schemes of a URL that Desktop.forward opens: web pages and mail, as the window's own links
// do. file:, smb:, ms-msdt: and the other handlers the system registers are not among them.
var urlSchemes = map[string]bool{"http": true, "https": true, "mailto": true}

// fileTypes are the extensions of the files that Desktop.forward writes and opens: documents and media that a
// viewer shows, and the connection files of remote desktop clients (the reason the field exists). The sidecar writes
// .rdp and .vnc files itself, from the forwarded address and a few harmless settings of the caller's content
// (connectionFile), so a crafted file can't name another server or turn on redirection. Anything the system could run, such as .desktop, .sh, .bat, .exe, .lnk, .jar, .app or
// .html and .svg, which run scripts, is refused. The file is written as text and never made executable.
var fileTypes = map[string]bool{
	".txt": true, ".md": true, ".csv": true, ".pdf": true, ".png": true, ".jpg": true, ".jpeg": true, ".gif": true,
	".webp": true, ".mp3": true, ".wav": true, ".ogg": true, ".mp4": true, ".webm": true, ".mov": true,
	".rdp": true, ".vnc": true,
}

// maxFileName bounds the name of a file a forward writes.
const maxFileName = 100

// checkOpen says whether req's OpenURL or OpenFile may be opened, with the placeholders as launch will fill them.
func checkOpen(req Request) error {
	switch {
	case req.OpenFile != "":
		_, err := safeFileName(req.OpenFileName)
		return err
	case req.OpenURL != "":
		return checkURL(strings.NewReplacer("{address}", "127.0.0.1:1", "{host}", "127.0.0.1", "{port}", "1").Replace(req.OpenURL))
	}
	return nil
}

// checkURL accepts a URL of an allowed scheme and nothing a shell or a handler could read differently: no control
// characters or spaces, and for a web page a host.
func checkURL(raw string) error {
	for _, r := range raw {
		if r <= ' ' || r == 0x7f {
			return errors.New("forward: the URL has a space or a control character")
		}
	}
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("forward: the URL is not valid: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if !urlSchemes[scheme] {
		return fmt.Errorf("forward: only http, https and mailto URLs are opened, not %q", u.Scheme)
	}
	if (scheme == "http" || scheme == "https") && u.Hostname() == "" {
		return errors.New("forward: the URL has no host")
	}
	if scheme == "mailto" {
		// Some mail clients honour fields such as attach= and attach a local file, so only the ones a link writes
		// for a person to read and send are allowed.
		q, err := url.ParseQuery(u.RawQuery)
		if err != nil {
			return fmt.Errorf("forward: the mailto URL is not valid: %w", err)
		}
		for k := range q {
			if !mailtoFields[strings.ToLower(k)] {
				return fmt.Errorf("forward: mailto URLs may set only to, cc, bcc, subject and body, not %q", k)
			}
		}
	}
	return nil
}

// mailtoFields are the header fields a mailto URL that Desktop.forward opens may set (RFC 6068).
var mailtoFields = map[string]bool{"to": true, "cc": true, "bcc": true, "subject": true, "body": true}

// safeFileName is the name a forward's file is written under: plain characters, an allowed extension, and no
// directory, so that the system takes it for the type it is and not another. An empty name is "forward.txt".
func safeFileName(name string) (string, error) {
	if name == "" {
		return "forward.txt", nil
	}
	if name != filepath.Base(name) || strings.ContainsAny(name, `/\`) {
		return "", errors.New("forward: the file name has a directory in it")
	}
	if len(name) > maxFileName {
		return "", errors.New("forward: the file name is too long")
	}
	for _, r := range name {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '.' || r == '-' || r == '_') {
			// Spaces and dots at the end are dropped by Windows, and a colon names a stream there: all would make
			// the file another type than the one checked.
			return "", errors.New("forward: the file name has only letters, digits, dots, dashes and underscores")
		}
	}
	if strings.HasSuffix(name, ".") || strings.HasPrefix(name, ".") {
		return "", errors.New("forward: the file name does not start or end with a dot")
	}
	ext := strings.ToLower(filepath.Ext(name))
	if !fileTypes[ext] {
		return "", fmt.Errorf("forward: files of type %q are not opened: they could run", ext)
	}
	return name, nil
}
