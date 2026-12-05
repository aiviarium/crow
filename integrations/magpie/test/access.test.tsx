// Who may see what of other people: an administrator sees their sign-in, email, groups and last visit and can
// disable them; anyone else sees names, and the pages for managing access are not drawn.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api } from "@crow/console/api"
import { FakeRpc } from "@crow/console/test/fake"
import { NS, testUi, until } from "@crow/console/test/render"
import { accessPlace } from "../src/views/access"

const live: (() => void)[] = []
afterEach(() => {
  for (const f of live.splice(0)) f()
})

function setup(admin: boolean) {
  const fake = new FakeRpc()
  // Without a directory the people are the records of those who signed in, which is all a member can ever read.
  fake.w.accounts = null
  const ada = fake.w.users[0]!
  // What the hub gives a member: the public fields only, and no directory.
  const mo = fake.w.users[1]!
  fake.on("magpie.users", "Users.me", () => ({ user: admin ? ada : mo, admin, personalSpace: "sp" }))
  if (!admin) {
    fake.on("magpie.users", "Users.list", () => ({
      users: [
        { id: ada.id, principal: ada.principal, name: ada.name, disabled: false, groups: [], createdAt: ada.createdAt },
        { id: mo.id, principal: mo.principal, name: mo.name, disabled: false, groups: [], createdAt: mo.createdAt },
      ],
    }))
    fake.on("rookery.accounts", "Accounts.list", () => {
      throw new Error("not for you")
    })
  }
  const t = testUi()
  const ctx = { api: new Api(fake), ui: t.ui, ns: NS }
  const place = accessPlace(ctx)
  live.push(t.dispose)
  return place
}

group("people", () => {
  test("a member sees names, handles and since when, and no way to disable anyone", async () => {
    const place = setup(false)
    await until(() => place.people.items().length === 2, "the people")
    await until(() => place.groups.admin() === false && !place.people.loading(), "them loaded")
    expect(place.people.columns().map((c) => c.key)).toEqual(["name", "handle", "since"])
    expect(place.people.items().map((i) => i.label)).toEqual(["Ada", "Mo"])
    for (const it of place.people.items()) expect(it.menu ?? []).toEqual([])
  })

  test("an administrator sees how they sign in, their email, groups and last visit, and can disable", async () => {
    const place = setup(true)
    await until(() => place.groups.admin(), "the administrator known")
    await until(() => place.people.items().length === 2, "the people")
    expect(place.people.columns().map((c) => c.key)).toEqual(["name", "login", "email", "state", "groups", "seen"])
    const items = place.people.items()
    expect(items[0]!.fields?.groups).not.toBe("")
    expect(items[1]!.fields?.seenAgo).toBe("never")
    expect((items[0]!.menu ?? []).map((m) => m.label)).toEqual(["Disable"])
  })
})
