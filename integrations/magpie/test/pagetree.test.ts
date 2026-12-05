import { expect, describe as group, test } from "bun:test"
import { pageTree, type TreePage } from "../src/views/pagetree"

const page = (id: string): TreePage => ({ id, uri: `doc:${id}`, updatedAt: new Date(0) })
const show = { label: (d: TreePage) => d.id, meta: () => "" }

group("pageTree", () => {
  test("pages with subpages are branches, unread ones are branches to open, leaves have no children", () => {
    const kids: Record<string, TreePage[] | undefined> = {
      root: [page("a"), page("b"), page("c")],
      "doc:a": [page("a1")],
      "doc:b": [],
      "doc:a1": [],
      // "doc:c" isn't read yet
    }
    const tree = pageTree((u) => kids[u], "root", show)
    expect(tree.map((n) => n.id)).toEqual(["a", "b", "c"])
    expect(tree[0]?.children?.map((n) => n.id)).toEqual(["a1"])
    expect(tree[1]?.children).toBeUndefined()
    expect(tree[2]?.children).toEqual([])
  })

  test("a loop in the parent records is cut where it comes back, not drawn forever", () => {
    const kids: Record<string, TreePage[]> = {
      root: [page("a")],
      "doc:a": [page("b")],
      "doc:b": [page("a"), page("c")],
      "doc:c": [],
    }
    const tree = pageTree((u) => kids[u], "root", show)
    expect(tree[0]?.children?.[0]?.children?.map((n) => n.id)).toEqual(["c"])
  })

  test("a page under itself is left out", () => {
    const kids: Record<string, TreePage[]> = { root: [page("a")], "doc:a": [page("a")] }
    expect(pageTree((u) => kids[u], "root", show)[0]?.children).toEqual([])
  })
})
