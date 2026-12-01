// Crow's stylesheet: one CSS file per area, on Sparrow's tokens (--sp-*), in the kit's `components` layer. Each part
// calls ensureCrowStyles() when it draws, so a page that uses a part gets the CSS once.

import assistant from "./assistant/assistant.css" with { type: "text" }
import board from "./board/board.css" with { type: "text" }
import chat from "./chat/chat.css" with { type: "text" }
import code from "./code/code.css" with { type: "text" }
import composer from "./composer/composer.css" with { type: "text" }
import dictation from "./dictation/dictation.css" with { type: "text" }
import playground from "./playground/playground.css" with { type: "text" }
import widgets from "./widgets/widgets.css" with { type: "text" }

export const CROW_CSS = [chat, composer, code, board, widgets, dictation, assistant, playground].join("\n")

/** Adds Crow's stylesheet to the document once. */
export function ensureCrowStyles(doc: Document = document): void {
  if (doc.querySelector("style[data-crow-ui]")) return
  const el = doc.createElement("style")
  el.dataset.crowUi = ""
  el.textContent = CROW_CSS
  doc.head.appendChild(el)
}
