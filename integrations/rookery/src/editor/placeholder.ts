// The placeholder is a decoration on the empty field's paragraph, so it isn't content and doesn't move the caret.

import { Plugin } from "prosemirror-state"
import { Decoration, DecorationSet } from "prosemirror-view"

export function placeholder(text: string): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const doc = state.doc
        const only = doc.childCount === 1 ? doc.firstChild : null
        if (!only?.isTextblock || only.content.size > 0 || only.type !== doc.type.schema.nodes.paragraph) return null
        return DecorationSet.create(doc, [
          Decoration.node(0, only.nodeSize, { class: "rk-editor__empty", "data-placeholder": text }),
        ])
      },
    },
  })
}
