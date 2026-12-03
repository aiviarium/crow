// The console's own layout classes (rk-*), on the --sp-* tokens; the token lint checks this file.

const css = `
@layer app {
  .rk-fill { flex: 1; min-height: 0; }
  .rk-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .rk-row--tight { gap: 6px; }
  .rk-row--loose { gap: 16px; }
  .rk-row--snug { gap: 4px; }
  .rk-row--top { align-items: flex-start; }
  .rk-row--end { justify-content: flex-end; }
  .rk-row--center { justify-content: center; }
  .rk-stack { display: flex; flex-direction: column; gap: 8px; }
  .rk-stack--tight { gap: 4px; }
  .rk-stack--snug { gap: 6px; }
  .rk-stack--loose { gap: 12px; }
  .rk-grow { flex: 1; min-width: 0; }
  .rk-nowrap { white-space: nowrap; }
  .rk-strong { font-weight: 600; }
  .rk-plain { font-weight: 400; }
  .rk-pad { padding: 8px; }
  .rk-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
  .rk-summary { cursor: pointer; }
  .rk-full { width: 100%; height: 100%; }
  .rk-indent { padding-left: calc(var(--rk-depth, 0) * 18px); }
  [hidden].rk-stack, [hidden].rk-full { display: none; }
  .rk-picture { width: 64px; height: 64px; border-radius: var(--sp-radius-full); object-fit: cover; }
  .rk-picture--none { border: 1px dashed currentColor; }
  .rk-term-pane { height: calc(100dvh - 200px); min-height: 320px; display: flex; flex-direction: column; }
  .rk-term-pane > * { flex: 1; min-height: 0; }
  .rk-desk { display: flex; flex: 1; min-height: 0; }
  .rk-desk__stage {
    position: relative; flex: 1; min-width: 0; overflow: hidden;
    border-radius: var(--sp-radius-lg); background: var(--sp-raised);
  }
  .rk-desk__notice { position: absolute; top: 12px; left: 12px; right: 12px; z-index: 1; }
  .rk-desk__tab { height: min(72vh, 900px); min-height: 320px; border-radius: var(--sp-radius); overflow: hidden; }
  .rk-desk__tab[hidden] { display: none; }
  .rk-desk__full { flex: 1; min-height: calc(100vh - 140px); border-radius: var(--sp-radius); overflow: hidden; }
  .rk-code { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 240px; }
  .rk-code > .sp-context { flex: 1; min-height: 0; display: flex; flex-direction: column; border-radius: 0; }
  .rk-code__mount { flex: 1; min-width: 0; min-height: 240px; overflow: hidden; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); }
  .rk-files { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .rk-files__name { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
  .rk-files__name .sp-icon { color: var(--sp-text-3); flex: none; }
  .rk-files__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .rk-files__target { color: var(--sp-text-3); font-family: var(--sp-mono); font-size: var(--sp-fs-small); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rk-files__mode { color: var(--sp-text-3); font-family: var(--sp-mono); font-size: var(--sp-fs-small); }
  .sp-main__body:not([data-fill]) > .sp-main__inner:has(.rk-file-view) { max-width: none; display: flex; flex-direction: column; min-height: 100%; padding-block: 16px; }
  .sp-main__inner:has(.rk-file-view) > .sp-view-stack { flex: 1; min-height: 0; }
  .sp-main__body[data-fill] .rk-file-view { min-height: 0; }
  .sp-main__body[data-fill] .rk-file { gap: 0; }
  .sp-main__body[data-fill] .rk-file__body { border: 0; border-radius: 0; }
  .sp-main__inner:has(.rk-term-view) { max-width: none; }
  .rk-term-view { display: flex; flex-direction: column; gap: 8px; }
  .sp-main__body[data-fill] .rk-term-view, .sp-bench__sidepage[data-fill] .rk-term-view { flex: 1; min-height: 0; gap: 0; }
  .sp-main__body[data-fill] .sp-view-stack:has(> .rk-term-view), .sp-bench__sidepage[data-fill] .sp-view-stack:has(> .rk-term-view) { display: flex; flex-direction: column; gap: 0; }
  .sp-main__body[data-fill] .rk-term-pane, .sp-bench__sidepage[data-fill] .rk-term-pane { flex: 1; height: auto; min-height: 0; }
  .sp-main__body[data-fill] .rk-term-pane .sp-terminal, .sp-bench__sidepage[data-fill] .rk-term-pane .sp-terminal { border-radius: 0; }
  .sp-main__body[data-fill] .rk-term-view > .sp-callout { margin: 8px; }
  .rk-file-view { flex: 1; display: flex; flex-direction: column; min-height: calc(100vh - 100px); }
  .rk-files__heading { margin-bottom: 4px; color: var(--sp-text-3); font-size: var(--sp-fs-caption); }
  .rk-files__where-btn { max-width: 220px; gap: 6px; }
  @media (max-width: 720px) { .rk-files__where-btn .rk-files__label { display: none; } }
  .rk-files__where { display: flex; flex-direction: column; gap: 2px; min-width: 340px; max-width: min(480px, 80vw); }
  .rk-files__root { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--sp-row); padding: 0 8px; border: 0; border-radius: var(--sp-radius-sm); background: transparent; color: var(--sp-text); font: inherit; text-align: start; cursor: pointer; }
  .rk-files__root:hover { background: var(--sp-hover); }
  .rk-files__root[data-current] { background: var(--sp-active); }
  .rk-files__root .rk-files__label { flex: none; }
  .rk-files__root .rk-files__target { margin-inline-start: auto; }
  .rk-files__acts { margin-top: 6px; padding: 8px 8px 2px; border-top: 1px solid var(--sp-line); }
  .rk-files__drop { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; gap: 8px; border: 2px dashed var(--sp-accent); border-radius: var(--sp-radius-lg); background: color-mix(in srgb, var(--sp-bg) 80%, transparent); color: var(--sp-accent-text); pointer-events: none; }
  .rk-file__other { display: flex; align-items: center; justify-content: center; flex: 1; min-height: 240px; overflow: auto; }
  .rk-file__image { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: var(--sp-radius); }
  .rk-filepanel { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 6px; }
  .rk-filepanel__head { display: flex; align-items: center; gap: 8px; flex: none; }
  .rk-filepanel__body { display: flex; flex-direction: column; flex: 1; min-height: 0; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); overflow: hidden; }
  .sp-sidebar .rk-filepanel__body { border: 0; border-radius: 0; }
  .rk-file { display: flex; flex-direction: column; gap: 8px; flex: 1; min-height: 0; height: 100%; }
  .rk-file__bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex: none; }
  .rk-file__body { display: flex; flex-direction: column; flex: 1; min-height: 0; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); overflow: hidden; background: var(--sp-layer-1); }
  .rk-code[data-bare] { min-height: 0; flex: 1; }
  .rk-code[data-bare] .rk-code__mount { border: 0; border-radius: 0; min-height: 0; }
  .rk-code[data-fit] { flex: none; min-height: 0; }
  .rk-code[data-fit] .rk-code__mount { flex: none; min-height: 0; }
  /* Until Monaco has drawn, it is made out of sight in the whole space, and the plain text stands in where the space
     starts: only after a moment, so an editor made quickly (its module loaded already) shows nothing first. */
  .rk-code:not([data-code="ready"]) > .sp-context { position: absolute; inset: 0; visibility: hidden; }
  .rk-code:not([data-code="ready"]) .rk-code__mount { position: absolute; inset: 0; }
  .rk-code:not([data-code="ready"]) > :not(.sp-context) { flex: 1; min-height: 0; }
  .rk-code[data-code="loading"] > :not(.sp-context) { animation: rk-late 0s linear 400ms backwards; }
  @keyframes rk-late { from { visibility: hidden; } }
  /* A page of Settings fills its editor group as a list does: the rows span it, in a scrolling column of their own. */
  .rk-settings { flex: 1; min-height: 0; padding: 8px 8px 32px; overflow-y: auto; }
  .rk-settings > .sp-empty { margin-top: 32px; }
  .rk-set__pending { display: inline-flex; flex: none; gap: 6px; }
  .rk-set__value { padding: 4px 8px; border-radius: var(--sp-radius-sm); background: var(--sp-fill-faint); color: var(--sp-text-2); font-family: var(--sp-mono); font-size: var(--sp-fs-small); overflow-wrap: anywhere; }
}
`

let installed = false

/** Adds the console's stylesheet to the page, once. */
export function installStyle(doc: Document = document): void {
  if (installed || doc.getElementById("rookery-console-style")) return
  installed = true
  const el = doc.createElement("style")
  el.id = "rookery-console-style"
  el.textContent = css
  doc.head.appendChild(el)
}
