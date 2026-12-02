// The immersive rail's view groups (docs/ui.md 8.1, 5.12): each group is a box of icon tiles that folds into one tile.
// When the boxes do not all fit, the least recently used group folds, until they fit or only the groups that must
// stay open are left. Nothing unfolds by itself when room comes back.

/** A run of views on the rail: a group's (boxed, foldable) or loose ones without a group (`group` is ""). */
export interface RailRun {
  group: string;
  count: number;
}

/** Sizes along the rail, in CSS px: a tile, the gap between runs and inside a box, a box's padding, its fold handle. */
export const RAIL = { tile: 44, gap: 4, inner: 2, pad: 0, head: 16 } as const;

/** The length a run takes along the rail. */
export function runLength(r: RailRun, folded: boolean, tile: number = RAIL.tile): number {
  if (!r.group) return r.count * tile + Math.max(0, r.count - 1) * RAIL.gap;
  if (folded) return tile;
  return 2 * RAIL.pad + RAIL.head + r.count * (RAIL.inner + tile);
}

/** The length of every run, with the gaps between them; `tile` is a tile's length along the rail. */
export function railLength(runs: readonly RailRun[], folded: ReadonlySet<string>, tile: number = RAIL.tile): number {
  return runs.reduce((n, r, i) => n + (i ? RAIL.gap : 0) + runLength(r, folded.has(r.group), tile), 0);
}

/**
 * The groups folded so the rail fits in `room`: those already folded, then the open ones least recently used first
 * (`used` gives a later number to a later use), never one in `keep`. `tile` is a tile's length along the rail. Unchanged when `room` is unknown (0 or less).
 */
export function foldToFit(
  runs: readonly RailRun[],
  folded: ReadonlySet<string>,
  room: number,
  used: ReadonlyMap<string, number>,
  keep: ReadonlySet<string> = new Set(),
  tile: number = RAIL.tile,
): Set<string> {
  const out = new Set(folded);
  if (room <= 0) return out;
  const open = runs
    .filter((r) => r.group && !out.has(r.group) && !keep.has(r.group))
    .sort((a, b) => (used.get(a.group) ?? 0) - (used.get(b.group) ?? 0));
  for (const r of open) {
    if (railLength(runs, out, tile) <= room) break;
    out.add(r.group);
  }
  return out;
}
