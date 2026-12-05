// Loading data into a view: @crow/kit's loader with Rookery's words for errors.

import { attempt as kitAttempt, load as kitLoad, useLoad as kitUseLoad, type Loaded } from "@crow/kit"
import { describe } from "./rpc"

export type { Loaded }

/** Starts loading at once (see @crow/kit's `load`), describing a failure the way Rookery's errors read. */
export function load<T>(fetch: () => Promise<T>, initial?: T): Loaded<T> {
  return kitLoad(fetch, initial, { describe })
}

/** The React form of `load`, reloading when `deps` change. */
export function useLoad<T>(fetch: () => Promise<T>, deps: readonly unknown[] = [], initial?: T): Loaded<T> {
  return kitUseLoad(fetch, deps, initial, { describe })
}

/** Runs an action and says how it went, for buttons: the error as text, or undefined. */
export function attempt(f: () => Promise<unknown>): Promise<string | undefined> {
  return kitAttempt(f, { describe })
}
