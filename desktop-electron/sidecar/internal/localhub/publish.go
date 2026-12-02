package localhub

import (
	"log/slog"

	"github.com/aiviarium/sparrow/go/client"
)

// publishLocalHub writes desc to client.LocalHubPath so local programs find this hub.
// The returned function removes the description if it is still this process's.
func publishLocalHub(desc *client.LocalHub, log *slog.Logger) func() {
	if err := client.WriteLocalHub(desc); err != nil {
		log.Warn("localhub: could not publish the hub for local programs", "err", err)
		return func() {}
	}
	log.Info("localhub: published the hub for local programs", "path", client.LocalHubPath(), "app", desc.App)
	return client.RemoveLocalHub
}
