package main

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"io/fs"
	"net/http"
	"regexp"
	"strings"
)

// hostJS is window.sparrowHost in the Electron window: it calls the bindings through the preload's bridge.
//
//go:embed host.js
var hostJS []byte

var inlineScript = regexp.MustCompile(`(?s)<script\b([^>]*)>(.*?)</script>`)

// inlineScriptHashes returns a CSP source ('sha256-…') for each inline <script> of the pages, import maps included.
func inlineScriptHashes(fsys fs.FS, pages ...string) []string {
	var out []string
	seen := map[string]bool{}
	for _, p := range pages {
		b, err := fs.ReadFile(fsys, p)
		if err != nil {
			continue
		}
		for _, m := range inlineScript.FindAllSubmatch(b, -1) {
			if strings.Contains(string(m[1]), "src=") {
				continue
			}
			sum := sha256.Sum256(m[2])
			src := "'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
			if !seen[src] {
				seen[src] = true
				out = append(out, src)
			}
		}
	}
	return out
}

// contentSecurityPolicy is the window's policy. Scripts come from the page's own origin, the hashes of its inline
// scripts, and blob: URLs (the hull imports hash-verified web modules from blob: URLs). Connections may go to
// loopback (the embedded hub, the WebTransport bridge) and to remote hubs over https and wss.
func contentSecurityPolicy(hashes []string) string {
	script := append([]string{"'self'", "blob:", "'wasm-unsafe-eval'"}, hashes...)
	return strings.Join([]string{
		"default-src 'none'",
		"script-src " + strings.Join(script, " "),
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: blob: https: http://127.0.0.1:*",
		"font-src 'self' data: blob:",
		"media-src 'self' data: blob:",
		"connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* https: wss:",
		"worker-src 'self' blob:",
		"frame-src 'self' blob:",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	}, "; ")
}

// webHandler serves the web client with the Electron host.js, under the CSP. With live set (a -web-dir in
// development) the pages may change under it, so the inline script hashes are taken again on every request.
func webHandler(fsys fs.FS, live bool) http.Handler {
	pages := []string{"index.html", "playground/index.html"}
	csp := contentSecurityPolicy(inlineScriptHashes(fsys, pages...))
	files := http.FileServerFS(fsys)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		h := w.Header()
		policy := csp
		if live {
			policy = contentSecurityPolicy(inlineScriptHashes(fsys, pages...))
		}
		h.Set("Content-Security-Policy", policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-cache")
		if r.URL.Path == "/host.js" {
			h.Set("Content-Type", "text/javascript")
			_, _ = w.Write(hostJS)
			return
		}
		files.ServeHTTP(w, r)
	})
}
