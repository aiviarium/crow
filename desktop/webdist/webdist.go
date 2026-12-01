// Package webdist holds Crow's web client for the desktop apps' windows: packages/web built into dist/ (bun run
// desktop-web at the repository root, which CI runs before every Go build here). Only dist/.keep is committed, so
// a Go build without that step still compiles and shows a page that says what to run.
package webdist

import (
	"embed"
	"io/fs"
	"testing/fstest"
)

//go:embed all:dist
var files embed.FS

// missing is the window's page when dist/ has no build.
const missing = `<!doctype html><html><head><meta charset="utf-8"><title>Crow</title></head>
<body style="font:14px system-ui;background:#0c0c0c;color:#ddd;padding:2rem">
<p>This build has no web client. Run <code>bun run desktop-web</code> at the repository root and build again.</p>
</body></html>
`

// FS returns the client's files, index.html at the root.
func FS() fs.FS {
	sub, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err)
	}
	if _, err := fs.Stat(sub, "index.html"); err != nil {
		return fstest.MapFS{"index.html": {Data: []byte(missing)}}
	}
	return sub
}
