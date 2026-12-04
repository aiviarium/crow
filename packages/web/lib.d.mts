export const webDir: string
export function pkgDir(name: string): string
export function integrations(): { name: string; short: string; dir: string }[]
export function libTree(): [string, string][]
export function importMap(): { imports: Record<string, string> }
export function withImportMap(html: string, map?: { imports: Record<string, string> }): string
export function integrationsModule(): string
export function buildIsStale(): boolean
