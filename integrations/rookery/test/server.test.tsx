import { afterEach, expect, describe as group, test } from "bun:test"
import type { ServerInfo, WebInfo } from "@crow/console/api"
import { FakeRpc } from "@crow/console/test/fake"
import { button, collected, type Drawn, draw, fill, fire, text, toggle, until } from "@crow/console/test/render"
import { newSource, pluginsPlace, sourceFields } from "../src/views/plugins"
import { blockedTitle, crowOf, crowWebUrl, serverPage } from "../src/views/server"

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

const BLOCKER =
  "Rookery 0.4.0 has plugin API 2.0.0, and the installed plugin parrot 0.12.0 needs ^1.1.0: it would stop working. Update the plugin's source first, or upgrade with force."

function info(o: Partial<ServerInfo["release"]> = {}, more: Partial<ServerInfo> = {}): ServerInfo {
  return {
    version: "0.3.0",
    os: "linux",
    arch: "amd64",
    autoUpgrade: false,
    canUpgrade: true,
    release: { source: "github.com/aiviarium/rookery", latest: "0.4.0", newer: true, checkedAt: new Date(), ...o },
    ...more,
  }
}

const noWeb: WebInfo = { versions: [] }

/** A hub with rookery.server (and rookery.web) answering from `server` and `web`. */
function hub(server: ServerInfo, web: WebInfo = noWeb) {
  const fake = new FakeRpc(undefined, ["rookery.server", "rookery.web", "rookery.jobs"])
  fake.on("rookery.server", "Server.status", () => server)
  fake.on("rookery.server", "Server.checkRelease", () => server)
  fake.on("rookery.server", "Server.setAutoUpgrade", (on) => ({ ...server, autoUpgrade: on }))
  fake.on("rookery.server", "Server.upgrade", () => ({ id: "j-up", kind: "server.upgrade" }))
  fake.on("rookery.web", "Web.status", () => web)
  return fake
}

const calloutTitles = (el: Element) =>
  [...el.querySelectorAll('[data-part="callout"]')].map((c) => [c.getAttribute("data-tone"), c.textContent ?? ""])

group("the server page", () => {
  test("a newer release with nothing in its way: Upgrade lets Rookery pick it", async () => {
    const fake = hub(info())
    const d = keep(draw((c) => serverPage(c), {}, fake))
    await until(() => text(d.el).includes("0.3.0"), "the server")
    expect(text(d.el)).toContain("Rookery 0.4.0 is available")
    expect(text(d.el)).toContain("linux/amd64")
    button(d.el, "Upgrade to 0.4.0").click()
    await until(() => fake.called("Server.upgrade").length === 1, "the upgrade")
    expect(fake.called("Server.upgrade")[0]?.input).toEqual({ version: undefined, force: undefined })
  })

  test("blockers: each message as Rookery words it, no plain Upgrade, and Upgrade anyway forces that release", async () => {
    const fake = hub(info({ blockers: [{ message: BLOCKER, plugin: "parrot", version: "0.12.0" }] }))
    const d = keep(draw((c) => serverPage(c), {}, fake))
    await until(() => text(d.el).includes(BLOCKER), "the blocker")
    expect(calloutTitles(d.el)).toEqual([["danger", expect.stringContaining("Rookery 0.4.0 would break an installed plugin")]])
    expect(() => button(d.el, "Upgrade to 0.4.0")).toThrow()
    button(d.el, "Upgrade anyway").click()
    await until(() => fake.called("Server.upgrade").length === 1, "the forced upgrade")
    expect(fake.called("Server.upgrade")[0]?.input).toEqual({ version: "0.4.0", force: true })
  })

  test("blocker titles: plugins counted once, and a release with no manifest", () => {
    expect(
      blockedTitle("0.4.0", [
        { message: "a", plugin: "x" },
        { message: "b", plugin: "x" },
        { message: "c", plugin: "y" },
      ]),
    ).toBe("Rookery 0.4.0 would break 2 installed plugins")
    expect(blockedTitle("0.4.0", [{ message: "no manifest" }])).toBe(
      "Rookery 0.4.0 can't be checked against the installed plugins",
    )
  })

  test("no release newer: nothing to upgrade to, blockers or not", async () => {
    const fake = hub(info({ latest: "0.3.0", newer: false, blockers: [{ message: BLOCKER }] }))
    const d = keep(draw((c) => serverPage(c), {}, fake))
    await until(() => text(d.el).includes("Newest release"), "the server")
    expect(text(d.el)).not.toContain(BLOCKER)
    expect(() => button(d.el, "Upgrade to 0.3.0")).toThrow()
    expect(() => button(d.el, "Upgrade anyway")).toThrow()
  })

  test("a server installed by an earlier release says it can't upgrade itself, and offers no upgrade", async () => {
    const d = keep(draw((c) => serverPage(c), {}, hub(info({}, { canUpgrade: false }))))
    await until(() => text(d.el).includes("can't upgrade itself"), "the note")
    expect(() => button(d.el, "Upgrade to 0.4.0")).toThrow()
  })

  test("a rolled back upgrade is reported with Rookery's reason", async () => {
    const upgrade = {
      id: "u1",
      state: "rolledBack" as const,
      from: "0.3.0",
      to: "0.4.0",
      at: new Date(),
      message: "not healthy after 60 s",
    }
    const d = keep(draw((c) => serverPage(c), {}, hub(info({ latest: "0.4.0", newer: true }, { upgrade }))))
    await until(() => text(d.el).includes("Rolled back to 0.3.0"), "the rollback")
    expect(text(d.el)).toContain("not healthy after 60 s")
    expect(text(d.el)).toContain("rolled back")
  })

  test("upgrading by itself is a switch", async () => {
    const fake = hub(info())
    const d = keep(draw((c) => serverPage(c), {}, fake))
    await until(() => text(d.el).includes("Upgrade by itself"), "the switch")
    toggle(d.el, "Off")
    await until(() => fake.called("Server.setAutoUpgrade").length === 1, "the change")
    expect(fake.called("Server.setAutoUpgrade")[0]?.input).toBe(true)
  })

  test("without rookery.server it says so", () => {
    const d = keep(draw((c) => serverPage(c), {}, new FakeRpc(undefined, ["rookery.hosts"])))
    expect(text(d.el)).toContain("not available")
  })

  test("the web build: what the hub serves, by Crow's release when it came from one, and a fetched build to serve", async () => {
    const web: WebInfo = {
      source: { url: "https://github.com/aiviarium/crow/releases/download/v0.2.0/crow-web-0.2.0.tar.gz" },
      current: "aaaaaaaaaaaa",
      candidate: { digest: "b".repeat(64), size: 2048, checkedAt: new Date(), verified: true, current: false },
      versions: [
        {
          id: "aaaaaaaaaaaa",
          digest: "a".repeat(64),
          size: 1024,
          files: 10,
          bytes: 4096,
          at: new Date(),
          origin: "https://github.com/aiviarium/crow/releases/download/v0.1.0/crow-web-0.1.0.tar.gz",
        },
      ],
    }
    const fake = hub(info({ latest: "0.3.0", newer: false }), web)
    fake.on("rookery.web", "Web.accept", (r) => ({ ...web, current: r.digest.slice(0, 12), candidate: undefined }))
    const d = keep(draw((c) => serverPage(c), {}, fake))
    await until(() => text(d.el).includes("Crow 0.1.0"), "the web build")
    expect(text(d.el)).toContain("A newer build was fetched")
    button(d.el, "Serve it").click()
    await until(() => fake.called("Web.accept").length === 1, "the accept")
    expect(fake.called("Web.accept")[0]?.input).toEqual({ digest: "b".repeat(64) })
  })
})

group("Crow's web builds", () => {
  test("a release's archive on Crow's releases, none for a dev build", () => {
    expect(crowWebUrl("0.2.0")).toBe("https://github.com/aiviarium/crow/releases/download/v0.2.0/crow-web-0.2.0.tar.gz")
    expect(crowWebUrl("v1.0.0-rc.1")).toBe(
      "https://github.com/aiviarium/crow/releases/download/v1.0.0-rc.1/crow-web-1.0.0-rc.1.tar.gz",
    )
    expect(crowWebUrl("0.0.0-dev+0123456789ab")).toBeUndefined()
    expect(crowWebUrl("0.0.0-dev")).toBeUndefined()
  })
  test("the release a build came from, by its archive's name", () => {
    expect(crowOf("https://mirror.example/crow/crow-web-0.3.1.tar.gz")).toBe("0.3.1")
    expect(crowOf("upload")).toBeUndefined()
    expect(crowOf(undefined)).toBeUndefined()
  })
})

group("adding a plugin source", () => {
  test("a git repository follows its releases unless told otherwise", () => {
    expect(newSource({ kind: "git", location: " https://github.com/aiviarium/parrot ", releases: true })).toEqual({
      kind: "git",
      location: "https://github.com/aiviarium/parrot",
      releases: true,
      releaseUrl: undefined,
    })
    expect(
      newSource({ kind: "git", location: "https://git.example/p.git", releases: true, releaseUrl: "https://mirror.example/p" }),
    ).toEqual({
      kind: "git",
      location: "https://git.example/p.git",
      releases: true,
      releaseUrl: "https://mirror.example/p",
    })
    expect(
      newSource({ kind: "git", location: "https://git.example/p.git", releases: false, ref: "main", releaseUrl: "x" }),
    ).toEqual({
      kind: "git",
      location: "https://git.example/p.git",
      ref: "main",
    })
    expect(newSource({ kind: "folder", location: "/srv/plugins", releases: true, ref: "main" })).toEqual({
      kind: "folder",
      location: "/srv/plugins",
    })
  })
  test("the dialog's fields follow the kind and whether it follows releases", () => {
    expect(sourceFields("git", true).map((f) => f.key)).toEqual(["kind", "location", "releases", "releaseUrl"])
    expect(sourceFields("git", false).map((f) => f.key)).toEqual(["kind", "location", "releases", "ref"])
    expect(sourceFields("folder", true).map((f) => f.key)).toEqual(["kind", "location"])
  })
  test("the dialog adds a git source that follows releases, and one that follows a branch once switched off", async () => {
    const fake = new FakeRpc()
    const s = keep(draw((c) => collected(c, pluginsPlace(c).sources), {}, fake))
    await until(() => text(s.el).includes("https://git.example/plugins.git"), "the sources")
    button(s.el, "Add a source").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the source dialog")
    const dialog = () => document.body.querySelector(".sp-dialog") as Element
    expect(text(dialog())).toContain("Release mirror")
    fill(dialog(), "Where", "https://github.com/aiviarium/parrot")
    fire(dialog().querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }))
    await until(() => fake.called("Sources.add").length === 1, "the source added")
    expect(fake.called("Sources.add")[0]?.input).toEqual({
      kind: "git",
      location: "https://github.com/aiviarium/parrot",
      ref: undefined,
      releases: true,
      releaseUrl: undefined,
    })
    await until(() => !document.body.querySelector(".sp-dialog form"), "the dialog closed")
    button(s.el, "Add a source").click()
    await until(() => !!document.body.querySelector(".sp-dialog form"), "the dialog again")
    // The form's switch, by the label that names it.
    const label = [...dialog().querySelectorAll("label")].find((l) => text(l).trim() === "Follow releases")
    ;(document.getElementById(label?.htmlFor ?? "") as HTMLElement).click()
    await until(() => text(dialog()).includes("Branch or tag"), "the branch field")
    fill(dialog(), "Where", "https://git.example/more.git")
    fill(dialog(), "Branch or tag", "main")
    fire(dialog().querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }))
    await until(() => fake.called("Sources.add").length === 2, "the second source")
    expect(fake.called("Sources.add")[1]?.input).toEqual({
      kind: "git",
      location: "https://git.example/more.git",
      ref: "main",
      releases: undefined,
      releaseUrl: undefined,
    })
  })
  test("a source that follows releases shows its release and the newer one", async () => {
    const fake = new FakeRpc()
    fake.w.sources = [
      {
        id: "s-r",
        kind: "git",
        location: "https://github.com/aiviarium/parrot",
        commit: "c".repeat(40),
        latest: "d".repeat(40),
        plugins: ["parrot"],
        releases: true,
        version: "0.12.0",
        latestVersion: "0.13.0",
      },
    ]
    const s = keep(draw((c) => collected(c, pluginsPlace(c).sources), {}, fake))
    await until(() => text(s.el).includes("0.12.0"), "the source's release")
    expect(text(s.el)).toContain("0.13.0")
    expect(text(s.el)).toContain("releases")
  })
})
