// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Rect } from '../../model/types';
import { cornerOf } from './grid';
import { cornerAt, type Path } from './paths';
import { LANE, LANE_REACH, MIN_CLEARANCE } from './tuning';

/** Nearer than this to another line, a run is better off with its jog. */
const CLOSEST = LANE / 2;

/**
 * Takes out the small steps a line is left with.
 *
 * The search moves a line over to the next track to pass a box with room to spare, and
 * once every run has its place the two tracks may be a few px apart: a step that says
 * nothing. Where one of the two runs can go straight on, clear of the boxes and of the
 * other lines, the step goes. Answers whether any did.
 */
export function straighten(paths: readonly Path[], nodes: readonly Rect[], rectOf: (id: string) => Rect | undefined): boolean {
  let changed = false;
  for (const path of paths) {
    if (path.fixed) continue;
    for (let k = 0; k + 2 < path.at.length; k++) {
      if (Math.abs(path.at[k]! - path.at[k + 2]!) >= LANE) continue;
      const from = [k, k + 2].find((run) => fits(path, k, path.at[run]!, paths, nodes, rectOf));
      if (from === undefined) continue;
      path.at.splice(k, 3, path.at[from]!);
      path.track.splice(k, 3, path.track[from]!);
      path.axes.splice(k, 2);
      changed = true;
      k = -1;
    }
  }
  return changed;
}

/** Whether runs `k` to `k + 2` of a path can be one run at `at`. */
function fits(
  path: Path, k: number, at: number, paths: readonly Path[], nodes: readonly Rect[], rectOf: (id: string) => Rect | undefined,
): boolean {
  const axis = path.axes[k]!;
  const [one, other] = [cornerAt(path, k - 1, path.at), cornerAt(path, k + 3, path.at)];
  const [low, high] = [Math.min(one, other), Math.max(one, other)];
  const ends = [k === 0 ? rectOf(path.sourceId) : undefined, k + 3 === path.at.length ? rectOf(path.targetId) : undefined];
  const across = (r: Rect) => (axis === 0 ? [r.y, r.y + r.height] : [r.x, r.x + r.width]) as [number, number];
  const along = (r: Rect) => (axis === 0 ? [r.x, r.x + r.width] : [r.y, r.y + r.height]) as [number, number];
  for (const end of ends) {
    if (!end) continue;
    const [from, to] = across(end);
    if (at < from + cornerOf(to - from) || at > to - cornerOf(to - from)) return false;
  }
  for (const node of nodes) {
    const [from, to] = along(node);
    if (to <= low || from >= high) continue;
    const [near, far] = across(node);
    if (at > near - MIN_CLEARANCE && at < far + MIN_CLEARANCE) return false;
  }
  return paths.every((beside) => beside === path || beside.at.every((where, j) => {
    if (beside.axes[j] !== axis || Math.abs(where - at) >= CLOSEST) return true;
    const [a, b] = [cornerAt(beside, j - 1, beside.at), cornerAt(beside, j + 1, beside.at)];
    return Math.max(a, b) + LANE_REACH <= low || Math.min(a, b) >= high + LANE_REACH;
  }));
}
