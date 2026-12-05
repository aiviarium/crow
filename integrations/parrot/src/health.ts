// Parrot's health source for the shell's health page (crow.health:<facet>): each machine's service, with its version
// and when it started, and each agent CLI's version and sign-in state. A service older than Providers.service shows
// only its CLIs.

import { CALL_TIMEOUT_MS, compatNote, type Hub } from "./hub"

interface Finding {
  level: "error" | "warn"
  subject: string
  message: string
}

interface ServiceInfo {
  version: string
  startedAt: Date
  sessions: number
  log: { at: Date; text: string }[]
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const UNIMPLEMENTED = 12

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
          const c = hub.client(m.facet)
          const [providers, service] = await Promise.all([
            c.call("Providers.list", null, { timeoutMs: CALL_TIMEOUT_MS }).catch((e: unknown) => e as Error),
            (c.caller.call(m.facet, "Providers.service", null, { timeoutMs: CALL_TIMEOUT_MS }) as Promise<ServiceInfo>).catch(
              (e: unknown) => e as Error & { status?: number },
            ),
          ])
          return { machine: m, providers, service }
        }),
      )
      const services: string[][] = []
      const clis: string[][] = []
      for (const { machine, providers, service } of machines) {
        const where = machine.label
        if (service instanceof Error) {
          if ((service as { status?: number }).status !== UNIMPLEMENTED)
            findings.push({
              level: "error",
              subject: `parrot on ${where}`,
              message: `the service does not answer: ${messageOf(service)}`,
            })
          services.push([where, "-", "-", "-"])
        } else services.push([where, service.version, service.startedAt.toISOString(), String(service.sessions)])
        if (providers instanceof Error) {
          findings.push({
            level: "error",
            subject: `parrot on ${where}`,
            message: `its agent CLIs could not be read: ${messageOf(providers)}`,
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
          { title: "Services", columns: ["Machine", "Version", "Started", "Sessions"], rows: services },
          { title: "Agent CLIs", columns: ["Machine", "CLI", "Version", "State", "Signed in with"], rows: clis },
        ],
        raw: machines.map(({ machine, providers, service }) => ({
          facet: machine.facet,
          providers: providers instanceof Error ? { error: messageOf(providers) } : providers,
          service: service instanceof Error ? { error: messageOf(service) } : service,
        })),
      }
    },
  }
}
