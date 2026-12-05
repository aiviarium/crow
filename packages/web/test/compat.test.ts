// A connection refused for its version, as the page tells the person: the hub's protocol or host API against Crow's.
import { describe, expect, it } from "bun:test"
import { SparrowError, Status } from "@aiviarium/sparrow"
import { HttpError } from "@aiviarium/sparrow-client"
// @ts-expect-error: the page's plain module
import { versionMessage } from "../page/compat.js"

const crow = { name: "crow", version: "0.4.0" }

/** A GoAway(unsupported_version) at Hello, as the session hands it on: the hub's reason with both sides' versions. */
const goAway = (server: number[], client: number[]) =>
  new SparrowError(
    Status.unsupported_version,
    `no common protocol version: the client offers [${client.join(" ")}], this server speaks ${server.join(" ")}: the server speaks [${server.join(" ")}], this client [${client.join(" ")}]`,
    undefined,
    { remote: true, notDispatched: true },
  )

describe("a connection refused for its version", () => {
  it("names the protocols, and upgrading the hub when it is older than Crow", () => {
    expect(versionMessage(goAway([1], [2]), crow, "3.3.0")).toBe(
      "The hub speaks Sparrow protocol 1, and Crow 0.4.0 speaks 2. Upgrade the hub.",
    )
  })

  it("names the protocols, and updating Crow when the hub is newer", () => {
    expect(versionMessage(goAway([3], [2]), crow, "3.3.0")).toBe(
      "The hub speaks Sparrow protocol 3, and Crow 0.4.0 speaks 2. Update Crow.",
    )
  })

  it("names the host API a hub needs, from its 426", () => {
    const e = new HttpError(426, "hostApi 3.3.0 is too old for this host (needs 3.4.0)\n")
    expect(versionMessage(e, crow, "3.3.0")).toBe("The hub needs host API 3.4.0, and Crow 0.4.0 has 3.3.0. Update Crow.")
  })

  it("leaves every other error as it is", () => {
    expect(versionMessage(new HttpError(401, "unauthorized"), crow, "3.3.0")).toBeUndefined()
    expect(versionMessage(new SparrowError(Status.unavailable, "gone"), crow, "3.3.0")).toBeUndefined()
    expect(versionMessage(new Error("boom"), crow, "3.3.0")).toBeUndefined()
    expect(versionMessage(undefined, crow, "3.3.0")).toBeUndefined()
  })
})
