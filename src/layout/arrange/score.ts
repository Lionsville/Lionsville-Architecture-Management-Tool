// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What one arrangement costs, so the best of several can be kept.
 *
 * Everything is in one unit: a link one step long, a step being a box and the
 * gap beside it.
 *
 * - **fit** — how far a reader has to zoom out to see all of it. Nothing while
 *   it fits a window of the wanted shape at full size, which is why a chain of
 *   five stays a line; past that every box is read that much smaller, so it
 *   counts per box. The area and the shape are both in it: it is the side of
 *   the smallest window of that shape the drawing fits in.
 * - **length** — the lines as they will about run, weighted.
 * - **crossings**, **bends** — of those same lines.
 * - **backward** — links drawn against the flow, and half as much for those
 *   drawn neither way.
 */
import type { Laid } from './grid';
import type { Problem } from './problem';
import { againstFlow, COST } from './refine';
import { crossingsOf, type Runs } from './runs';
import type { Score } from './types';

/** The window a drawing is held to, in its own pixels: 1600 × 1000, or as much in the shape that is wanted. */
const WINDOW_AREA = 1600 * 1000;
/** What a box costs drawn at half its size. */
const SMALLER = 9;
/** What a box costs on a drawing twice as large as its boxes need, which decides only between equals. */
const LOOSER = 0.12;

/** The side of the smallest window of the wanted shape that holds this. */
const windowOver = (width: number, height: number, aspect: number) => Math.max(width / aspect, height);

export function fitCost(width: number, height: number, problem: Problem): number {
  const count = problem.ids.length;
  const side = windowOver(width, height, problem.aspect);
  const needed = Math.sqrt((count * problem.stepX * problem.stepY) / problem.aspect);
  return count * (SMALLER * Math.max(0, side / Math.sqrt(WINDOW_AREA / problem.aspect) - 1) + LOOSER * Math.max(0, side / Math.max(needed, 1) - 1));
}

export function scoreOf(laid: Laid, runs: Runs, problem: Problem): Score {
  const fit = fitCost(laid.width, laid.height, problem);
  const { length } = runs;
  const crossings = COST.crossing * crossingsOf(runs.runs, problem.links);
  const bends = (COST.bend / 2) * runs.bends;
  let backward = 0;
  for (const { a, b, weight, flow } of problem.edges) {
    const inside = problem.clusterOf[a] !== undefined && problem.clusterOf[a] === problem.clusterOf[b];
    const across = (laid.x[b] - laid.x[a] + (problem.sizes.width[b] - problem.sizes.width[a]) / 2) / problem.stepX;
    const down = (laid.y[b] - laid.y[a] + (problem.sizes.height[b] - problem.sizes.height[a]) / 2) / problem.stepY;
    backward += Math.sqrt(weight) * problem.insist * (inside && problem.inner === 'x' ? againstFlow(across, down, flow) : againstFlow(down, across, flow));
  }
  return { fit, length, crossings, bends, backward, total: fit + length + crossings + bends + backward };
}
