// The integration's own classes (pa-*), on the --sp-* tokens; the token lint checks this file.

const css = `
@layer app {
  /* The chat fills its editor group: the conversation scrolls, the composer stays at the foot. */
  .pa-chat { display: flex; flex-direction: column; flex: 1; min-height: 0; height: 100%; background: var(--sp-layer-1); }
  .pa-chat--empty { align-items: center; justify-content: center; }
  .pa-chat__body { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .pa-chat__body > .sp-split { flex: 1; min-height: 0; }
  .pa-chat__main { display: flex; flex-direction: column; flex: 1; min-height: 0; min-width: 0; height: 100%; }
  .pa-chat__stage { display: flex; flex: 1; min-height: 0; }
  .pa-chat__scroll { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  /* The column of widgets beside the conversation; it folds into the bar when the chat is narrow. */
  .pa-chat__side { flex: none; width: 280px; padding: 16px 16px 16px 0; overflow-y: auto; box-sizing: border-box; }
  .pa-chat__switch { flex: none; padding: 8px 12px 0; }

  /* A session's terminal beside the chat, or in its place on a phone. */
  .pa-term { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; height: 100%; background: var(--sp-layer-1); }
  .pa-term[data-state="none"], .pa-term[data-state="failed"] { align-items: center; justify-content: center; }
  .pa-term__head { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--sp-line); color: var(--sp-text-3); font-size: var(--sp-fs-label); }
  .pa-term__title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--sp-mono); font-size: var(--sp-fs-caption); }
  .pa-term__body { flex: 1; min-height: 0; min-width: 0; display: flex; }
  .pa-term__body > * { flex: 1; min-width: 0; }

  .pa-chat__column {
    display: flex; flex-direction: column; gap: 16px; box-sizing: border-box;
    width: 100%; max-width: 820px; margin: 0 auto; padding: 20px 24px;
  }
  .pa-chat__foot { flex: none; }
  .pa-chat__foot > .pa-chat__column { padding-top: 0; padding-bottom: 16px; gap: 8px; }

  .pa-where { display: inline-flex; align-items: center; gap: 12px; min-width: 0; color: var(--sp-text-3); font-size: var(--sp-fs-label); }
  .pa-where__part { display: inline-flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pa-where__changes { color: var(--sp-warn); font-family: var(--sp-font); }
  .pa-where__part:first-child { font-family: var(--sp-mono); font-size: var(--sp-fs-caption); }

  .pa-user { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  .pa-user[data-state="cancelled"] .cr-msg--user { opacity: 0.6; }
  .pa-user__text { white-space: pre-wrap; }
  .pa-user__files { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .pa-user__file { display: inline-flex; align-items: center; gap: 4px; color: var(--sp-text-2); font-size: var(--sp-fs-label); }

  .pa-user__state { display: inline-flex; align-items: center; gap: 2px; }

  /* The turn that waits for the provider's account to have room, over the queue. */
  .pa-turn { display: flex; align-items: center; padding: 2px 4px; color: var(--sp-text-3); font-size: var(--sp-fs-label); }

  /* The queued messages over the composer. */
  .pa-queue { display: flex; flex-direction: column; border: 1px solid var(--sp-line); border-radius: var(--sp-radius-md); background: var(--sp-layer-1); overflow: hidden; }
  .pa-queue[data-paused] { border-color: var(--sp-warn); }
  .pa-queue__head { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 12px; color: var(--sp-text-3); font-size: var(--sp-fs-label); }
  .pa-queue__title { font-weight: 600; color: var(--sp-text-2); }
  .pa-queue__fill { flex: 1; }
  .pa-queue__list { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow-y: auto; }
  .pa-queue__row { display: flex; align-items: center; gap: 8px; padding: 4px 8px 4px 4px; border-top: 1px solid var(--sp-line); min-height: 44px; box-sizing: border-box; }
  .pa-queue__row[data-dragging] { opacity: 0.5; }
  .pa-queue__row[data-drop="before"] { box-shadow: inset 0 2px 0 var(--sp-accent); }
  .pa-queue__row[data-drop="after"] { box-shadow: inset 0 -2px 0 var(--sp-accent); }
  .pa-queue__text { flex: 1; min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; padding-left: 4px; }
  .pa-queue__actions, .pa-queue__moves { display: inline-flex; align-items: center; gap: 2px; flex: none; }
  .pa-queue__grip { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 28px; padding: 0; border: 0; background: none; color: var(--sp-text-3); cursor: grab; border-radius: var(--sp-radius-sm); }
  .pa-queue__grip:hover { color: var(--sp-text-2); background: var(--sp-hover); }
  .pa-queue__edit { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 4px 0 4px 4px; }
  .pa-queue__edit-actions { display: flex; justify-content: flex-end; gap: 6px; }

  /* What the agent asks, at the end of the conversation while the turn waits. */
  .pa-requests { display: flex; flex-direction: column; gap: 12px; }
  .pa-request { display: flex; flex-direction: column; gap: 8px; }
  .pa-request--box {
    padding: 12px 14px; border: 1px solid var(--sp-warn); border-radius: var(--sp-radius-md); background: var(--sp-layer-2);
  }
  .pa-request__title { font-weight: 600; }
  .pa-request__detail { margin: 0; color: var(--sp-text-2); font-size: var(--sp-fs-label); white-space: pre-wrap; }
  .pa-request__options { display: flex; flex-direction: column; gap: 6px; }
  .pa-request__actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }

  /* The start dialog. */
  .pa-start { display: flex; flex-direction: column; gap: 14px; }
  .pa-start__row { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
  .pa-start__actions { display: flex; justify-content: flex-end; gap: 8px; }

  .pa-note { display: flex; align-items: center; gap: 6px; color: var(--sp-text-3); font-size: var(--sp-fs-label); }
  .pa-note[data-level="warning"] { color: var(--sp-warn); }

  /* An agent's Markdown, in the reply's column. */
  .pa-md { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .pa-md p, .pa-md ul, .pa-md ol, .pa-md blockquote, .pa-md h3, .pa-md h4, .pa-md h5, .pa-md h6 { margin: 0; }
  .pa-md ul, .pa-md ol { padding-left: 20px; display: flex; flex-direction: column; gap: 2px; }
  .pa-md__h { font-size: var(--sp-fs-large); font-weight: 600; }
  .pa-md blockquote { padding-left: 12px; border-left: 2px solid var(--sp-line-strong); color: var(--sp-text-2); }
  .pa-md a { color: var(--sp-accent-text); }
  .pa-md hr { width: 100%; border: 0; border-top: 1px solid var(--sp-line); }
  .pa-md__code {
    padding: 1px 4px; border-radius: var(--sp-radius-xs); background: var(--sp-active);
    font-family: var(--sp-mono); font-size: var(--sp-fs-label);
  }
  .pa-md__table { max-width: 100%; overflow-x: auto; }
  .pa-md table { border-collapse: collapse; font-size: var(--sp-fs-label); }
  .pa-md th, .pa-md td { padding: 4px 10px; border: 1px solid var(--sp-line); text-align: left; }
  .pa-md th[data-align="center"], .pa-md td[data-align="center"] { text-align: center; }
  .pa-md th[data-align="right"], .pa-md td[data-align="right"] { text-align: right; }

  /* A host's Agents page (setup/). */
  .pa-agent-detail { display: block; font-weight: 400; white-space: normal; }
  .pa-inline { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pa-inline--tight { gap: 6px; }

  :root[data-phone] .pa-chat__side { display: none; }
  :root[data-phone] .pa-chat__column { padding-left: 12px; padding-right: 12px; }
  :root[data-phone] .pa-where__part:last-child { display: none; }
}
`

let installed = false

/** Adds the integration's stylesheet to the page, once. */
export function installStyle(doc: Document = document): void {
  if (installed || doc.getElementById("parrot-agents-style")) return
  installed = true
  const el = doc.createElement("style")
  el.id = "parrot-agents-style"
  el.textContent = css
  doc.head.appendChild(el)
}
