// Who may see what of other people: an administrator sees their sign-in, email, groups and last visit and can
// disable them; anyone else sees names, and the pages for managing access are not drawn.

import { afterEach, expect, describe as group, test } from "bun:test"
import { Api } from "../src/api"
import { accessPlace } from "../src/views/access"
import { FakeRpc } from "./fake"
import { NS, testUi, until } from "./render"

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
  fake.on("rookery.users", "Users.me", () => ({ user: admin ? ada : mo, admin, personalSpace: "sp" }))
  if (!admin) {
    fake.on("rookery.users", "Users.list", () => ({
      users: [
        { id: ada.id, principal: ada.principal, name: ada.name, disabled: false, groups: [], createdAt: ada.createdAt },
        { id: mo.id, principal: mo.principal, name: mo.name, disabled: false, groups: [], createdAt: mo.createdAt },
      ],
    }))
    fake.on("rookery.users", "Directory.directory", () => {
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
  test("a member sees names, with no email, groups, last visit or way to disable anyone", async () => {
    const place = setup(false)
    await until(() => place.people.items().length === 2 && place.groups.admin !== undefined, "the people")
    await until(() => !place.people.loading(), "them loaded")
    for (const it of place.people.items()) {
      expect(it.fields?.email).toBe("")
      expect(it.fields?.groups).toBe("")
      expect(it.fields?.seenAgo).toBe("")
      expect(it.menu ?? []).toEqual([])
    }
    expect(place.people.items().map((i) => i.label)).toEqual(["Ada", "Mo"])
    expect(place.groups.admin()).toBe(false)
  })

  test("an administrator sees all of it, and can disable", async () => {
    const place = setup(true)
    await until(() => place.groups.admin(), "the administrator known")
    await until(() => place.people.items().length === 2, "the people")
    const items = place.people.items()
    expect(items.length).toBe(2)
    expect(items[0]!.fields?.groups).not.toBe("")
    expect(items[1]!.fields?.seenAgo).toBe("never")
    expect((items[0]!.menu ?? []).map((m) => m.label)).toEqual(["Disable"])
  })
})
