package main

import (
	"context"
	_ "embed"
	"flag"
	"log"
	"log/slog"
	"net/http"
	"strings"

	"github.com/helightdev/crow/desktop/core"
	"github.com/helightdev/crow/desktop/webdist"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// hostJS replaces the web client's browser host: the page reaches the App service through the Wails runtime.
//
//go:embed host.js
var hostJS []byte

// shippedRoutes lists how this build may reach a remote hub, see core.ShippedRoutes. A distribution narrows it with
// -ldflags "-X main.shippedRoutes=direct".
var shippedRoutes = "direct,local"

// App is the Wails service: the shared core.App, whose exported methods the page calls as main.App.<Method>.
type App struct {
	*core.App
	ctl core.Lifecycle
}

// ServiceStartup starts the embedded hub when the app starts. Wails calls it with the app's context.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctl.Startup(ctx)
	return nil
}

// ServiceShutdown stops the embedded hub and anything else the app started.
func (a *App) ServiceShutdown() error {
	a.ctl.Shutdown()
	return nil
}

// wailsShell is core.Shell on the Wails app and its window.
type wailsShell struct {
	app    *application.App
	window *application.WebviewWindow
}

func (s *wailsShell) OpenURL(u string) error     { return s.app.Browser.OpenURL(u) }
func (s *wailsShell) Emit(name string, data any) { s.app.Event.Emit(name, data) }

func (s *wailsShell) ReloadApp() {
	if s.window != nil {
		s.window.SetURL("/")
	}
}

func (s *wailsShell) ShowWindow() {
	if s.window != nil {
		s.window.Restore()
		s.window.Focus()
	}
}

func main() {
	var flags core.CLIFlags
	flag.StringVar(&flags.ConfigPath, "config", "", "path to desktop config JSON (default: ~/.config/sparrow-desktop/config.json)")
	flag.StringVar(&flags.HubURL, "hub", "", "connect directly to a remote Sparrow hub HTTP base URL (e.g. https://hub.example.com)")
	flag.StringVar(&flags.Token, "token", "", "bearer token for -hub")
	flag.StringVar(&flags.RootKey, "root-key", "", "hex-encoded 32-byte Ed25519 root public key for signed web.modules")
	flag.BoolVar(&flags.Recovery, "recovery", false, "start on the embedded hub with the stock UI and no shell modules (also Ctrl+Alt+Shift+R)")
	flag.Parse()
	flags.ConnectURI = connectURIArg(flag.Args())
	// Electron is the primary app: local programs find its hub when both run, and this one's otherwise.
	flags.PublishAs, flags.PublishYield = "wails", true

	core.ShippedRoutes = shippedRoutes
	inner := core.NewApp(flags)
	a := &App{App: inner, ctl: core.Control(inner)}
	shell := &wailsShell{}
	files := application.BundledAssetFileServer(webdist.FS())
	app := application.New(application.Options{
		Name:        "Sparrow",
		Description: "Sparrow desktop",
		LogLevel:    slog.LevelWarn, // Wails logs every asset request at info
		Services:    []application.Service{application.NewService(a)},
		Assets: application.AssetOptions{
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/host.js" {
					w.Header().Set("Content-Type", "text/javascript")
					_, _ = w.Write(hostJS)
					return
				}
				files.ServeHTTP(w, r)
			}),
		},
		// Caught before the web view sees the key, so it works on any page the window shows, including an identity
		// provider's sign-in page that has none of the app's scripts.
		KeyBindings: map[string]func(application.Window){
			"ctrl+alt+shift+r": func(application.Window) { go a.EscapeHotkey() },
		},
		// A sparrow:// link opened while the app runs goes to the window that is already open.
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "dev.aiviarium.sparrow.desktop",
			OnSecondInstanceLaunch: func(d application.SecondInstanceData) {
				a.ctl.OpenLink(connectURIArg(d.Args))
			},
		},
		Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		a.ctl.OpenLink(e.Context().URL())
	})

	shell.window = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "Sparrow",
		Width:            1280,
		Height:           800,
		BackgroundColour: application.NewRGB(12, 12, 12), // matches the page background, so the window opens dark
		URL:              "/",
	})
	shell.app = app
	a.ctl.SetShell(shell)

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

// connectURIArg returns the first sparrow:// argument, or "".
func connectURIArg(args []string) string {
	for _, arg := range args {
		if s := strings.TrimSpace(arg); strings.HasPrefix(s, "sparrow://") {
			return s
		}
	}
	return ""
}
