// Test preload: happy-dom, and React told it runs under act.

import { afterAll, afterEach } from "bun:test"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "react"
import { removeTempRoot, runCleanups } from "./cleanup"

afterEach(runCleanups)
afterAll(removeTempRoot)

// The terminal links its emulator's stylesheet, which a test has no use for: loading it counts as done.
GlobalRegistrator.register({
  url: "http://localhost/",
  width: 1280,
  height: 800,
  settings: { handleDisabledFileLoadingAsSuccess: true },
})
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A click is drawn before the next line of a test runs, as a person sees it before clicking again: the tests read
// the screen right after clicking, and click through flows step by step.
const click = HTMLElement.prototype.click
HTMLElement.prototype.click = function (this: HTMLElement) {
  act(() => click.call(this))
}

// A label clicks its control after the click has gone all the way up, and not when a handler prevented it, as a
// browser does. happy-dom does it as the click passes the label, before React's listener at the root has run, so a
// switch inside a label (Base UI's) would toggle twice.
const dispatch = EventTarget.prototype.dispatchEvent
const labelDispatch = HTMLLabelElement.prototype.dispatchEvent
const activating = new Map<Event, HTMLLabelElement>()
EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event) {
  const top = event.eventPhase === Event.NONE
  const r = dispatch.call(this, event)
  const label = top ? activating.get(event) : undefined
  if (label) {
    activating.delete(event)
    const control = label.control
    if (!event.defaultPrevented && control && event.target !== control)
      control.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
  }
  return r
}
HTMLLabelElement.prototype.dispatchEvent = function (this: HTMLLabelElement, event: Event) {
  if (event.type === "click" && event instanceof MouseEvent && event.eventPhase !== Event.NONE) {
    if (!activating.has(event)) activating.set(event, this)
    return dispatch.call(this, event)
  }
  return labelDispatch.call(this, event)
}
