// The kit's icon and avatar as plain DOM, for chips in the composer's hand-drawn contenteditable.

import { hueOf, initialsOf, icon as kitIcon } from "@crow/kit"
import type { ChipArt } from "./editor"

const icons = new Map<string, Node>()

function icon(name: string): Node {
  let node = icons.get(name)
  if (!node) {
    const t = document.createElement("template")
    t.innerHTML = kitIcon(name, "sp-icon--sm")
    const el = t.content.firstElementChild
    if (el) {
      el.setAttribute("data-part", "icon")
      el.setAttribute("data-icon", name)
    }
    node = el ?? document.createTextNode("")
    icons.set(name, node)
  }
  return node.cloneNode(true)
}

function avatar(name: string): Node {
  const el = document.createElement("span")
  el.className = "sp-avatar sp-avatar--xs"
  el.dataset.hue = hueOf(name)
  el.setAttribute("aria-hidden", "true")
  const initials = document.createElement("span")
  initials.className = "sp-avatar__initials"
  initials.textContent = initialsOf(name)
  el.append(initials)
  return el
}

/** Chip art from the kit: Lucide icons through `icon`, and a person's initials in the kit's avatar. */
export const kitArt: ChipArt = { icon, avatar }
