// Parrot's health source for the shell's health page (crow.health:<facet>): each machine's service, with the version
// its facet names (parrot.version), and each agent CLI's version and sign-in state.

import { CALL_TIMEOUT_MS, compatNote, type Hub } from "./hub"

interface Finding {
  level: "error" | "warn"
  subject: string
  message: string
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

const STATUS: Record<string, string> = {
  ready: "ready",
  missing: "not installed",
  signedOut: "signed out",
  unsupported: "unsupported version",
  error: "error",
}

export function parrotHealth(hub: Hub) {
  return {
    title: "Parrot",
    async read() {
      const findings: Finding[] = []
      for (const p of hub.problems()) {
        const n = compatNote(p)
        findings.push({ level: n.tone === "danger" ? "error" : "warn", subject: "parrot.agents", message: n.text })
      }
      const machines = await Promise.all(
        hub.machines().map(async (m) => {
          const providers = await hub
            .client(m.facet)
            .call("Providers.list", null, { timeoutMs: CALL_TIMEOUT_MS })
            .catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))))
          return { machine: m, providers }
        }),
      )
      const services: string[][] = []
      const clis: string[][] = []
      for (const { machine, providers } of machines) {
        const where = machine.label
        services.push([where, machine.version ?? "-", providers instanceof Error ? "not answering" : "answering"])
        if (providers instanceof Error) {
          findings.push({
            level: "error",
            subject: `parrot on ${where}`,
            message: `the service does not answer: ${messageOf(providers)}`,
          })
          continue
        }
        for (const p of providers) {
          if (p.status === "error" || p.status === "unsupported")
            findings.push({
              level: "error",
              subject: `${p.label} on ${where}`,
              message: p.detail ?? STATUS[p.status] ?? p.status,
            })
          else if (p.status === "signedOut")
            findings.push({ level: "warn", subject: `${p.label} on ${where}`, message: p.detail ?? "signed out" })
          clis.push([where, p.label, p.version ?? "-", STATUS[p.status] ?? p.status, String(p.credential ?? "-")])
        }
      }
      return {
        findings,
        tables: [
          { title: "Services", columns: ["Machine", "Version", "State"], rows: services },
          { title: "Agent CLIs", columns: ["Machine", "CLI", "Version", "State", "Signed in with"], rows: clis },
        ],
        raw: machines.map(({ machine, providers }) => ({
          facet: machine.facet,
          version: machine.version,
          providers: providers instanceof Error ? { error: messageOf(providers) } : providers,
        })),
      }
    },
  }
}
