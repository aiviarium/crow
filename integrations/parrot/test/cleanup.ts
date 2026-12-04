// What a test leaves behind and removes after itself. The hook is the preload's, in setup.ts: a hook registered by a
// module that several test files import runs for the first of those files only, as bun loads the module once.

import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const cleanups: (() => Promise<void> | void)[] = []

/** Runs `fn` after the current test, latest first. */
export function afterTest(fn: () => Promise<void> | void): void {
  cleanups.push(fn)
}

/** Runs and clears what tests have asked to clean up. */
export async function runCleanups(): Promise<void> {
  for (const f of cleanups.splice(0).reverse()) await f()
}

let root: string | undefined

/** A folder for the tests' folders, which goes after the file whatever a test failed to remove. */
export function tempRoot(): string {
  root ??= realpathSync(mkdtempSync(join(tmpdir(), "crow-parrot-")))
  return root
}

/** Removes the folder that `tempRoot` made, if any. */
export function removeTempRoot(): void {
  if (root) rmSync(root, { recursive: true, force: true })
  root = undefined
}
