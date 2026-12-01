package localhub

import (
	"log/slog"
	"sync"
	"time"

	"github.com/aiviarium/sparrow/go/client"
)

// publishRecheck is how often an app that yields looks whether the description has become free.
var publishRecheck = 10 * time.Second

// publishLocalHub writes desc to client.LocalHubPath so local programs find this hub. With yield, it writes only
// while no other live process holds the description, and keeps checking so it takes over once that process is gone
// (the primary app quit). The returned function stops and removes the description if it is still this process's.
func publishLocalHub(desc *client.LocalHub, yield bool, every time.Duration, log *slog.Logger) func() {
	try := func() {
		if yield {
			if cur, err := client.ReadLocalHub(); err == nil && cur.PID != desc.PID && cur.PID > 0 && processAlive(cur.PID) {
				return
			}
		} else if cur, err := client.ReadLocalHub(); err == nil && cur.PID == desc.PID {
			return
		}
		if err := client.WriteLocalHub(desc); err != nil {
			log.Warn("localhub: could not publish the hub for local programs", "err", err)
			return
		}
		log.Info("localhub: published the hub for local programs", "path", client.LocalHubPath(), "app", desc.App)
	}
	try()
	if !yield {
		return client.RemoveLocalHub
	}
	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		t := time.NewTicker(every)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case <-t.C:
				if cur, err := client.ReadLocalHub(); err != nil || cur.PID != desc.PID {
					try()
				}
			}
		}
	}()
	var once sync.Once
	return func() {
		once.Do(func() {
			close(done)
			wg.Wait()
			client.RemoveLocalHub()
		})
	}
}

// processAlive reports whether a process with this ID runs (see process_*.go).
var processAlive = func(pid int) bool { return pidAlive(pid) }
