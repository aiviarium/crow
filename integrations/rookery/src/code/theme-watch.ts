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
  /** The configuration the editors have now, when it may not be the page's: it is checked at once. */
  applied?: string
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
  let stopped = false
  let last: string | undefined
  const run = () => {
    queued = false
    // A frame asked for before the watcher stopped finds nothing to do.
    if (stopped) return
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
  // What the editors started with is the baseline, so the first change that matters is the first to apply.
  last = o.applied ?? o.read()
  if (o.applied !== undefined) changed()
  const own = new MutationObserver(changed)
  own.observe(o.root, { attributes: true, attributeFilter: ["data-theme", "style", "class"] })
  const below = new MutationObserver(changed)
  below.observe(o.root, { attributes: true, attributeFilter: ["data-theme"], subtree: true })
  return () => {
    stopped = true
    own.disconnect()
    below.disconnect()
  }
}

/** What the watcher needs of the editors' mounts, apart from Monaco. */
export interface ThemedMountsOptions<T extends HTMLElement> {
  root: HTMLElement
  /** The configuration for the editors, read from one of them. */
  configurationFor: (at: T) => string
  apply: (configuration: string) => void
  later?: (fn: () => void) => void
}

/**
 * The elements editors are mounted in. The page's theme is watched while there is one, from the first to the last:
 * with no editor open there is nothing to theme. An editor that comes after a gap finds the editors' configuration
 * as it was left, so a theme that changed meanwhile is applied.
 */
export class ThemedMounts<T extends HTMLElement> {
  private readonly mounted = new Set<T>()
  private stop: (() => void) | undefined
  private applied: string | undefined

  constructor(private readonly o: ThemedMountsOptions<T>) {}

  /** Whether the page's theme is watched. */
  get watching(): boolean {
    return this.stop !== undefined
  }

  /** The first mount still there, which the theme is read from. */
  first(): T | undefined {
    return this.mounted.values().next().value
  }

  add(at: T) {
    this.mounted.add(at)
    this.stop ??= watchTheme({
      root: this.o.root,
      read: () => {
        const from = this.first()
        return from ? this.o.configurationFor(from) : undefined
      },
      apply: (c) => {
        this.applied = c
        this.o.apply(c)
      },
      later: this.o.later,
      applied: this.applied,
    })
  }

  /** Records the configuration the editors were started with. */
  started(configuration: string) {
    this.applied ??= configuration
  }

  delete(at: T) {
    this.mounted.delete(at)
    if (this.mounted.size === 0) {
      this.stop?.()
      this.stop = undefined
    }
  }
}
