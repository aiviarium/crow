// When the page's theme changes, the editors are themed again, and only then.

/** What the watcher needs from the page: kept apart from Monaco so it runs without it. */
export interface ThemeWatchOptions {
  /** The element whose attributes carry the theme and tokens (the document element). */
  root: HTMLElement
  /** The configuration the editors should have now, or undefined when no editor is open. */
  read: () => string | undefined
  /** Gives the editors a configuration. Called only when it differs from the last one. */
  apply: (configuration: string) => void
  /** Runs `fn` once the page has settled: a frame by default. */
  later?: (fn: () => void) => void
}

/**
 * Themes the editors again when the page's theme, accent or a hub's style changes. The root's own attributes are
 * watched, and `data-theme` anywhere below it (a part of the page can be themed apart); style and class changes
 * deeper down happen on every drag and animation frame and say nothing about the theme. A change that leaves the
 * configuration as it was applies nothing, so the editors aren't laid out again for it.
 */
export function watchTheme(o: ThemeWatchOptions): () => void {
  const later = o.later ?? ((fn) => void requestAnimationFrame(fn))
  let queued = false
  let last: string | undefined
  const run = () => {
    queued = false
    const next = o.read()
    if (next === undefined || next === last) return
    last = next
    o.apply(next)
  }
  const changed = () => {
    if (queued) return
    queued = true
    later(run)
  }
  const own = new MutationObserver(changed)
  own.observe(o.root, { attributes: true, attributeFilter: ["data-theme", "style", "class"] })
  const below = new MutationObserver(changed)
  below.observe(o.root, { attributes: true, attributeFilter: ["data-theme"], subtree: true })
  // What the editors start with is the baseline, so the first change that matters is the first to apply.
  last = o.read()
  return () => {
    own.disconnect()
    below.disconnect()
  }
}
