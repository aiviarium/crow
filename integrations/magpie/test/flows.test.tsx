// The console's flows against the fake: adding a host over SSH and with an invite, and invites.

import { afterEach, expect, describe as group, test } from "bun:test"
import { FakeRpc } from "@crow/console/test/fake"
import { button, collected, type Drawn, draw, fill as fillNow, text, until } from "@crow/console/test/render"
import { accessPlace } from "../src/views/access"

let drawn: Drawn[] = []
const keep = (d: Drawn) => {
  drawn.push(d)
  return d
}
afterEach(() => {
  for (const d of drawn) d.dispose()
  drawn = []
  document.body.innerHTML = ""
})

// As a person types, then clicks: React has drawn in between (fill and click run under act).
const fill = (scope: ParentNode, label: string, value: string) => {
  fillNow(scope, label, value)
}
const flow = () => document.body.querySelector(".sp-flow") as HTMLElement

group("invites", () => {
  test("a person: who, then the link and their machine's invite", async () => {
    const fake = new FakeRpc()
    const d = keep(draw((c) => collected(c, accessPlace(c).people), {}, fake))
    await until(() => text(d.el).includes("eve@example.com"), "the accounts")
    button(d.el, "Add person").click()
    await until(() => !!flow() && text(flow()).includes("Who are they?"), "the flow")
    fill(flow(), "Name", "Mo Example")
    fill(flow(), "Email", "not an address")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("An email address."), "the email refused")
    fill(flow(), "Email", "mo@example.com")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("What may they do?"), "the access step")
    button(flow(), "Add them").click()
    await until(() => text(flow()).includes("INVITE-LINK"), "the set-up link")
    expect(fake.called("Accounts.invite")[0]?.input).toMatchObject({
      email: "mo@example.com",
      name: "Mo Example",
      mail: false,
    })
    button(flow(), "Invite their machine").click()
    await until(() => !!flow() && text(flow()).includes("Who it is for"), "the machine's invite")
    expect((flow().querySelector("#mesh-invite-who") as HTMLInputElement).value).toBe("Mo Example's machine")
    button(flow(), "Cancel").click()
    // Closing reloads the accounts before the flow goes.
    await until(() => !document.body.querySelector(".sp-flow"), "the flow closed")
    await until(() => text(d.el).includes("mo@example.com"), "the new account listed")
  })

  test("a person put in groups gets a Magpie user for their principal at the hub's issuer, then the memberships", async () => {
    const fake = new FakeRpc()
    fake.w.users[0]!.principal = "user:ada@issuer-test"
    const d = keep(draw((c) => collected(c, accessPlace(c).people), {}, fake))
    await until(() => text(d.el).includes("eve@example.com"), "the accounts")
    button(d.el, "Add person").click()
    await until(() => !!flow() && text(flow()).includes("Who are they?"), "the flow")
    fill(flow(), "Name", "Mo Example")
    fill(flow(), "Email", "mo+ops@example.com")
    button(flow(), "Next").click()
    await until(() => text(flow()).includes("What may they do?"), "the access step")
    ;(flow().querySelector("#add-person-group-g-ops") as HTMLElement).click()
    button(flow(), "Add them").click()
    await until(() => text(flow()).includes("is invited"), "the person invited")
    expect(fake.called("Users.ensure")[0]?.input).toEqual({
      principal: "user:inv-mo%2Bops%40example.com@issuer-test",
      name: "Mo Example",
      email: "mo+ops@example.com",
    })
    const user = fake.w.users.find((u) => u.principal.startsWith("user:inv-mo"))!
    expect(fake.called("Groups.addMember").map((c) => c.input)).toEqual([{ group: "g-ops", user: user.id }])
  })
})
