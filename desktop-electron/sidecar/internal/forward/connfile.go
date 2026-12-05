package forward

import (
	"net"
	"strconv"
	"strings"
)

// rdpKeep are the settings of a caller's .rdp content that survive, with the type each must have. Everything else
// is dropped: a crafted file could name another server (full address, gatewayhostname, alternate shell) or turn on
// drive and device redirection.
var rdpKeep = []struct{ key, typ string }{
	{"screen mode id", "i"}, {"desktopwidth", "i"}, {"desktopheight", "i"}, {"session bpp", "i"},
	{"use multimon", "i"}, {"smart sizing", "i"}, {"dynamic resolution", "i"},
	{"username", "s"}, {"prompt for credentials", "i"},
}

// rdpFixed follow the address in every .rdp file. The clipboard stays on: the person connects to their own machine.
var rdpFixed = []string{
	"redirectdrives:i:0", "drivestoredirect:s:", "redirectprinters:i:0", "redirectcomports:i:0",
	"redirectsmartcards:i:0", "devicestoredirect:s:", "usbdevicestoredirect:s:", "camerastoredirect:s:",
	"redirectwebauthn:i:0", "redirectclipboard:i:1",
}

// connectionFile is what a forward writes for an .rdp or .vnc file: built here from the forward's address, with
// only a few harmless settings taken from the caller's content. ok is false for other file types.
func connectionFile(ext, content, addr string) (string, bool) {
	switch ext {
	case ".rdp":
		kept := map[string]string{}
		for _, line := range strings.Split(content, "\n") {
			line = strings.TrimSpace(line)
			parts := strings.SplitN(line, ":", 3)
			if len(parts) != 3 {
				continue
			}
			key, typ, val := strings.ToLower(strings.TrimSpace(parts[0])), strings.ToLower(strings.TrimSpace(parts[1])), parts[2]
			for _, k := range rdpKeep {
				if k.key != key || k.typ != typ || !plainValue(typ, val) {
					continue
				}
				kept[key] = typ + ":" + val
			}
		}
		var b strings.Builder
		for _, k := range rdpKeep {
			if v, ok := kept[k.key]; ok {
				b.WriteString(k.key + ":" + v + "\n")
			}
		}
		b.WriteString("full address:s:" + addr + "\n")
		for _, l := range rdpFixed {
			b.WriteString(l + "\n")
		}
		return b.String(), true
	case ".vnc":
		host, port, _ := net.SplitHostPort(addr)
		return "[connection]\nhost=" + host + "\nport=" + port + "\n", true
	}
	return "", false
}

func plainValue(typ, val string) bool {
	if typ == "i" {
		_, err := strconv.ParseUint(val, 10, 32)
		return err == nil
	}
	if val == "" || len(val) > 256 {
		return false
	}
	for _, r := range val {
		if r < ' ' || r == 0x7f {
			return false
		}
	}
	return true
}
