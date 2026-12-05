// Rookery's health source for the shell's health page (crow.health:<facet>): each host's link, rookeryd and terminal
// holder versions and quarantined facets, the plugins with their restarts, the server's version and upgrade, failed
// jobs and the warnings and errors the server logged. Older servers lack Server.problems and plugin restarts: the
// page shows what the server has.

import type { Api } from "@crow/console/api"

interface Finding {
  level: "error" | "warn"
  subject: string
  message: string
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const settled = async <T>(p: Promise<T>): Promise<T | Error> => p.catch((e) => (e instanceof Error ? e : new Error(String(e))))

export function rookeryHealth(api: Api) {
  return {
    title: "Rookery",
    async read() {
      const findings: Finding[] = []
      const add = (level: Finding["level"], subject: string, message: string) => findings.push({ level, subject, message })
      const [server, problems, hosts, plugins, jobs] = await Promise.all([
        settled(api.server.status()),
        settled(
          api.rpc.call("rookery.server", "Server.problems", null) as Promise<
            { at: Date; level: string; message: string; attrs: Record<string, string> }[]
          >,
        ),
        settled(api.hosts.list()),
        settled(api.plugins.list()),
        settled(api.jobs.list({ states: ["failed"], limit: 10 })),
      ])

      if (server instanceof Error) add("error", "server", `its status could not be read: ${server.message}`)
      else {
        if (server.release.problem) add("warn", "server", `the release check failed: ${server.release.problem}`)
        const u = server.upgrade
        if (u && (u.state === "failed" || u.state === "rolledBack"))
          add(
            "error",
            "server",
            `the upgrade to ${u.to} ${u.state === "failed" ? "failed" : "was rolled back"}${u.message ? `: ${u.message}` : ""}`,
          )
      }

      const holders = new Map<string, string>()
      if (hosts instanceof Error) add("error", "hosts", `could not be read: ${hosts.message}`)
      else {
        await Promise.all(
          hosts.map(async (h) => {
            const name = `host ${h.name}`
            if (h.state !== "online") {
              add("error", name, `its rookeryd is ${h.state}`)
              return
            }
            const t = await settled(api.host(h.id).terminals.status())
            if (t instanceof Error) holders.set(h.id, `? ${t.message}`)
            else {
              holders.set(h.id, t.version ?? "-")
              if (t.problem) add("error", name, `the terminal holder: ${t.problem}`)
            }
          }),
        )
        for (const h of hosts) {
          const name = `host ${h.name}`
          if (h.problem) add("error", name, h.problem.message)
          for (const q of h.quarantined ?? []) add("error", name, `the hub quarantined ${q.facet}: ${q.reason}`)
          if (h.behind) add("warn", name, `its rookeryd ${h.version ?? ""} is behind the server's build`)
        }
      }

      if (plugins instanceof Error) add("error", "plugins", `could not be read: ${plugins.message}`)
      else
        for (const p of plugins) {
          if (p.state === "failed") add("error", `plugin ${p.id}`, p.problem?.message ?? "it failed")
          const r = (p as { restarts?: number }).restarts
          if (r) add("warn", `plugin ${p.id}`, `its server half restarted ${r} times in the last ten minutes`)
        }

      if (!(jobs instanceof Error))
        for (const j of jobs) add("warn", `job ${j.kind}`, `failed: ${j.failure?.message ?? "no reason given"}`)
      if (!(problems instanceof Error))
        for (const p of problems.filter((x) => x.level === "error").slice(0, 10)) add("error", "server log", p.message)

      const tables = []
      if (!(hosts instanceof Error))
        tables.push({
          title: "Hosts",
          columns: ["Host", "Link", "rookeryd", "Holder", "Quarantined"],
          rows: hosts.map((h) => [
            h.name,
            h.state,
            `${h.version ?? "-"}${h.behind ? " (behind)" : ""}`,
            holders.get(h.id) ?? "-",
            String(h.quarantined?.length ?? 0),
          ]),
        })
      if (!(plugins instanceof Error))
        tables.push({
          title: "Plugins",
          columns: ["Plugin", "Version", "State", "Restarts"],
          rows: plugins.map((p) => [p.id, p.version, p.state, String((p as { restarts?: number }).restarts ?? 0)]),
        })
      if (!(problems instanceof Error) && problems.length)
        tables.push({
          title: "Server log",
          columns: ["At", "Level", "Message"],
          rows: problems.slice(0, 50).map((p) => [p.at.toISOString(), p.level, p.message]),
        })

      const raw = (v: unknown) => (v instanceof Error ? { error: messageOf(v) } : v)
      return {
        findings,
        tables,
        raw: {
          server: raw(server),
          problems: raw(problems),
          hosts: raw(hosts),
          holders: Object.fromEntries(holders),
          plugins: plugins instanceof Error ? raw(plugins) : plugins.map(({ definition: _, ...p }) => p),
          failedJobs: raw(jobs),
        },
      }
    },
  }
}
