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
  .rk-agent-detail { display: block; font-weight: 400; white-space: normal; }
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
  /* A terminal is a page that fills: it takes the height its shell's fill stage leaves, down to a usable least. */
  .rk-term-pane { flex: 1; min-height: 320px; display: flex; flex-direction: column; }
  .rk-term-pane > * { flex: 1; min-height: 0; }
  .rk-desk { display: flex; flex: 1; min-height: 0; }
  .rk-desk__stage {
    position: relative; flex: 1; min-width: 0; overflow: hidden;
    border-radius: var(--sp-radius-lg); background: var(--sp-raised);
  }
  .rk-desk__notice { position: absolute; top: 12px; left: 12px; right: 12px; z-index: 1; }
  .rk-desk--edge > .rk-desk__stage { border-radius: 0; }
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
  .sp-view-stack:has(> .rk-term-view) { display: flex; flex-direction: column; flex: 1; min-height: 0; gap: 0; }
  .rk-term-view { display: flex; flex-direction: column; flex: 1; min-height: 0; gap: 8px; }
  .rk-term-view__status { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .rk-term-view__message { min-width: 0; overflow: hidden; color: var(--sp-text-2); font-size: var(--sp-fs-caption); text-overflow: ellipsis; white-space: nowrap; }
  :is(.sp-egroup__body, .sp-bench__sidepage)[data-fill] .rk-term-view__status { padding: 4px 8px; }
  /* Edge to edge where the workbench's group is the page's frame. */
  :is(.sp-egroup__body, .sp-bench__sidepage)[data-fill] .rk-term-view { gap: 0; }
  :is(.sp-egroup__body, .sp-bench__sidepage)[data-fill] .rk-term-pane { min-height: 0; }
  :is(.sp-egroup__body, .sp-bench__sidepage)[data-fill] .rk-term-pane .sp-terminal { border-radius: 0; }
  :is(.sp-egroup__body, .sp-bench__sidepage)[data-fill] .rk-term-view > .sp-callout { margin: 8px; }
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
  /* Until the editor has drawn, it is made out of sight in the whole space, and the plain text stands in where the space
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
  /* Documents: the trees of pages, and a page with its outline, the pages that link to it and its versions. */
  .rk-docs { display: flex; flex-direction: column; gap: 16px; }
  .rk-docs__heading { margin: 0 0 6px; color: var(--sp-text-3); font-size: var(--sp-fs-caption); font-weight: 500; }
  .rk-docs__tree-head { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; }
  .rk-docs__tree-head > .rk-docs__heading { flex: 1; margin: 0; }
  .rk-docs__mark-list, .rk-doc__outline, .rk-doc__version-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
  .rk-docs__mark { display: flex; align-items: center; gap: 8px; width: 100%; min-height: var(--sp-row); padding: 0 8px; border: 0; border-radius: var(--sp-radius-sm); background: transparent; color: var(--sp-text); font: inherit; text-align: start; cursor: pointer; }
  .rk-docs__mark:hover { background: var(--sp-hover); }
  .rk-docs__mark .sp-icon { flex: none; color: var(--sp-text-3); }
  .rk-docs__mark-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rk-doc { display: flex; flex: 1; min-height: 0; gap: 16px; }
  .rk-doc__body { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
  .rk-doc__bar { display: flex; align-items: center; justify-content: flex-end; gap: 12px; min-height: 28px; flex: none; }
  .rk-doc__status { color: var(--sp-text-3); font-size: var(--sp-fs-caption); }
  .rk-doc__status--offline { color: var(--sp-warn); }
  .rk-doc__main { display: flex; flex: 1; min-height: 0; gap: 24px; overflow-y: auto; }
  .rk-doc__column { flex: 1; min-width: 0; max-width: 760px; margin: 0 auto; padding: 8px 0 64px; }
  .rk-doc__side { position: sticky; top: 0; flex: none; width: 220px; display: flex; flex-direction: column; gap: 20px; padding-top: 8px; }
  .rk-doc__side:empty { display: none; }
  .rk-doc__outline-item { display: block; width: 100%; padding: 3px 6px; border: 0; border-radius: var(--sp-radius-xs); background: transparent; color: var(--sp-text-2); font: inherit; font-size: var(--sp-fs-small); text-align: start; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rk-doc__outline-item:hover { background: var(--sp-hover); color: var(--sp-text); }
  .rk-doc__versions { flex: none; width: 320px; display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow-y: auto; padding: 8px 12px; border-left: 1px solid var(--sp-line); }
  .rk-doc__versions-head { display: flex; align-items: center; gap: 8px; }
  .rk-doc__versions-head > .rk-docs__heading { flex: 1; margin: 0; }
  .rk-doc__version { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 6px 8px; border: 0; border-radius: var(--sp-radius-sm); background: transparent; color: var(--sp-text); font: inherit; text-align: start; cursor: pointer; }
  .rk-doc__version:hover { background: var(--sp-hover); }
  .rk-doc__version--on { background: var(--sp-active); }
  .rk-doc__version-name { font-weight: 500; }
  .rk-doc__version-meta { color: var(--sp-text-3); font-size: var(--sp-fs-caption); }
  .rk-doc__preview { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sp-line); }
  @media (max-width: 1100px) { .rk-doc__side { display: none; } }
  @media (max-width: 760px) {
    .rk-doc--versions > .rk-doc__body { display: none; }
    .rk-doc__versions { width: 100%; border-left: 0; padding: 0; }
    .rk-doc__column { padding-bottom: 32px; }
  }
  /* An issue's page: the issue in a column, its properties beside it (under it on a narrow screen). */
  .rk-issue { display: flex; align-items: flex-start; gap: 32px; }
  .rk-issue__main { display: flex; flex: 1; flex-direction: column; gap: 20px; min-width: 0; max-width: 760px; padding-bottom: 48px; }
  .rk-issue__side { position: sticky; top: 0; flex: none; width: 260px; }
  .rk-issue__kicker { display: flex; align-items: center; gap: 8px; font-size: var(--sp-fs-small); }
  .rk-issue__key { flex: none; color: var(--sp-text-3); font-size: var(--sp-fs-small); font-variant-numeric: tabular-nums; }
  .rk-issue__desc { display: flex; flex-direction: column; gap: 4px; min-height: 64px; }
  .rk-issue__sec { display: flex; flex-direction: column; gap: 6px; }
  .rk-issue__sec-head { display: flex; align-items: center; gap: 8px; }
  .rk-issue__sec-head > .rk-docs__heading { flex: 1; margin: 0; }
  .rk-issue__line { display: flex; align-items: center; gap: 4px; }
  .rk-issue__line > .rk-docs__mark { flex: 1; min-width: 0; }
  .rk-issue__state { display: inline-grid; flex: none; place-items: center; }
  .rk-issue__hidden { color: var(--sp-text-3); cursor: default; }
  .rk-issue__hidden:hover { background: transparent; }
  .rk-issue__rel { display: flex; flex-direction: column; gap: 2px; }
  .rk-issue__rel-kind { padding: 0 8px; color: var(--sp-text-3); font-size: var(--sp-fs-caption); }
  .rk-issue__activity { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .rk-issue__thread { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: var(--sp-radius-md); background: var(--sp-fill-faint); }
  .rk-issue__comment { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .rk-issue__comment--answer { margin-left: 16px; padding-left: 12px; border-left: 2px solid var(--sp-line); }
  .rk-issue__comment-head { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  .rk-issue__event { padding: 0 12px; color: var(--sp-text-2); font-size: var(--sp-fs-small); }
  /* A conversation: its timeline over its composer, filling the page. */
  .rk-chat { display: flex; flex: 1; flex-direction: column; min-height: 0; min-width: 0; height: 100%; }
  .rk-chat__composer, .rk-chat__edit { flex: none; padding: 8px 16px 12px; }
  .rk-chat__edit { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 0; }
  .rk-chat__edit > :first-child { align-self: stretch; }
  .rk-chat > .sp-note { flex: none; margin: 8px 16px 12px; }
  .rk-chat__media { margin-top: 4px; }
  .rk-msg > :first-child { margin-top: 0; }
  .rk-msg__p, .rk-msg__list, .rk-msg__quote, .rk-msg__pre { margin: 0; }
  .rk-msg__p + .rk-msg__p, .rk-msg__p + .rk-msg__pre, .rk-msg__pre + .rk-msg__p { margin-top: 6px; }
  .rk-msg__p { white-space: pre-wrap; }
  .rk-msg__list { padding-inline-start: 20px; }
  .rk-msg__quote { padding-inline-start: 10px; border-inline-start: 2px solid var(--sp-line-strong); color: var(--sp-text-2); white-space: pre-wrap; }
  .rk-msg__pre { overflow-x: auto; padding: 8px 10px; border-radius: var(--sp-radius-md); background: var(--sp-layer-field); font-family: var(--sp-mono); font-size: var(--sp-fs-small); white-space: pre; }
  .rk-msg__code { padding: 1px 5px; border-radius: var(--sp-radius-sm); background: var(--sp-layer-field); font-family: var(--sp-mono); font-size: var(--sp-fs-small); }
  .rk-mention { padding: 0 4px; border-radius: var(--sp-radius-sm); background: var(--sp-active); color: var(--sp-text); font-weight: 500; }
  .rk-mention[data-me] { background: var(--sp-accent-soft); color: var(--sp-accent-text); }
  .rk-link { padding: 0; border: 0; background: none; color: var(--sp-accent-text); font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .rk-issue__composer { display: flex; flex-direction: column; gap: 8px; }
  .rk-issue__error { color: var(--sp-danger); }
  .rk-issue__props { display: grid; grid-template-columns: 88px minmax(0, 1fr); align-items: center; gap: 8px 12px; margin: 0; }
  .rk-issue__props > dt { color: var(--sp-text-3); font-size: var(--sp-fs-small); }
  .rk-issue__props > dd { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; margin: 0; }
  .rk-issue__names { min-width: 0; overflow: hidden; font-size: var(--sp-fs-small); text-overflow: ellipsis; white-space: nowrap; }
  .rk-issue__link { padding: 0; border: 0; background: none; color: var(--sp-accent-text); font: inherit; text-align: start; cursor: pointer; }
  @media (max-width: 900px) {
    .rk-issue { flex-direction: column-reverse; gap: 20px; }
    .rk-issue__side { position: static; width: 100%; }
  }
  /* A notification's page: who and when, what it says, its answers. */
  .rk-note { display: flex; flex-direction: column; gap: 16px; max-width: 640px; }
  .rk-note__from { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--sp-text-3); font-size: var(--sp-fs-small); }
  .rk-note__body { margin: 0; color: var(--sp-text); font-size: var(--sp-fs-large); line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
  .rk-note__answers { display: flex; flex-wrap: wrap; gap: 8px; }
  .rk-set__value { padding: 4px 8px; border-radius: var(--sp-radius-sm); background: var(--sp-fill-faint); color: var(--sp-text-2); font-family: var(--sp-mono); font-size: var(--sp-fs-small); overflow-wrap: anywhere; }
}
/* A page's field, over the editor's own look, which is unlayered: no box, the reading size. */
.rk-doc__column .rk-editor { min-height: 60vh; padding: 4px 0; border: 0; background: transparent; box-shadow: none; font-size: var(--sp-fs-large); line-height: 1.6; }
.rk-doc__column .rk-editor[data-drag] { padding-left: 28px; }
.rk-doc__column .rk-editor:focus { box-shadow: none; }
.rk-doc__column .rk-editor p { min-height: 1.6em; }
.rk-doc__column .rk-editor > h1:first-child { font-size: var(--sp-fs-display); line-height: 36px; }
/* An issue's description reads as the page does, without a box; a comment is text, without one either. */
.rk-issue__desc .rk-editor { min-height: 96px; padding: 4px 0; border: 0; background: transparent; box-shadow: none; line-height: 1.55; }
.rk-issue__desc .rk-editor:focus { box-shadow: none; }
.rk-issue__comment .rk-editor[aria-readonly=true] { min-height: 0; padding: 0; border: 0; line-height: 1.5; }
/* A phone keeps the editor's 16px, so focusing the page doesn't zoom it. */
@media (max-width: 760px) { .rk-doc__column .rk-editor { font-size: var(--sp-fs-mark); } .rk-doc__column .rk-editor > h1:first-child { font-size: var(--sp-fs-title-lg); line-height: 30px; } }
/* A repository: its head, the files beside their viewer, a change request's conversation. Phones stack them. */
.rk-src-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 28px; }
.rk-src-head__name { font-weight: 600; font-size: var(--sp-fs-title); }
.rk-src-view { display: flex; flex-direction: column; gap: 16px; padding-top: 12px; min-width: 0; }
.rk-src-label { color: var(--sp-text-3); font-family: var(--sp-mono); font-size: var(--sp-fs-small); }
.rk-src-files { display: grid; grid-template-columns: minmax(220px, 320px) minmax(0, 1fr); gap: 16px; align-items: start; }
.rk-src-files__view { min-width: 0; }
.rk-src-file { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.rk-src-file__head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.rk-src-file__path { flex: 1; min-width: 0; overflow: hidden; font-family: var(--sp-mono); font-size: var(--sp-fs-small); text-overflow: ellipsis; white-space: nowrap; }
.rk-src-diff { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.rk-src-body { margin: 0; white-space: pre-wrap; color: var(--sp-text-2); }
.rk-src-parents { display: flex; flex-wrap: wrap; gap: 8px; color: var(--sp-text-3); }
.rk-src-comments { display: flex; flex-direction: column; gap: 12px; }
.rk-src-comment { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sp-line); border-radius: var(--sp-radius-lg); }
.rk-src-comment__head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: var(--sp-fs-small); }
.rk-src-review { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.rk-src-review__buttons { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
@media (max-width: 760px) { .rk-src-files { grid-template-columns: minmax(0, 1fr); } }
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
