// The tree of pages under a parent, for the kit's tree.

import type { TreeNode } from "@crow/kit"

/** What the tree needs of a page. */
export interface TreePage {
  id: string
  uri: string
  updatedAt: Date
}

/**
 * The pages under `parent` as tree nodes. `children` gives a page's subpages, or undefined while they aren't read yet:
 * that page is a branch to open. A page that is its own ancestor (a loop in the parent records) is drawn once, where
 * it first comes, not forever.
 */
export function pageTree<D extends TreePage>(
  children: (uri: string) => readonly D[] | undefined,
  parent: string,
  show: { label: (d: D) => string; meta: (d: D) => string },
  seen: ReadonlySet<string> = new Set([parent]),
): TreeNode[] {
  return (children(parent) ?? []).flatMap((d): TreeNode[] => {
    if (seen.has(d.uri)) return []
    const kids = children(d.uri)
    return [
      {
        id: d.id,
        label: show.label(d),
        icon: "file-text",
        meta: show.meta(d),
        ...(kids === undefined
          ? { children: [] }
          : kids.length
            ? { children: pageTree(children, d.uri, show, new Set(seen).add(d.uri)) }
            : {}),
      },
    ]
  })
}
