export interface Manifest {
  schema: number
  component: string
  version: string
  commit: string
  provides: Record<string, string>
  requires: Record<string, string>
}
type Env = Record<string, string | undefined>
type Integration = { name: string; short?: string; dir: string }
export function hostApi(html?: string): string
export function requiresOf(list?: Integration[]): Record<string, string>
export function commitOf(env?: Env): string
export function versionOf(commit: string, env?: Env): string
export function manifest(opts?: { env?: Env; list?: Integration[]; html?: string }): Manifest
