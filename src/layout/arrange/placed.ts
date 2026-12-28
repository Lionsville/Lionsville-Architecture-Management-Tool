// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Clusters that say where they stand in the one they are in: row by row, and side by
 * side in each. What is in them is free: how wide each is drawn is tried, and its boxes
 * stand by their links.
 */
import { gridOf, type Grid } from './grid';
import { latticeOf } from './lattice';
import type { Problem } from './problem';

/** The room two of them keep beyond the gap, so each reads as a block and lines run between. */
const APART = 16;

export function placedGrids(cluster: string, problem: Problem): Grid[] {
  const widest = columnsAt(cluster, 1, problem);
  const seen = new Set<string>();
  const grids: Grid[] = [];
  for (let columns = columnsAt(cluster, Infinity, problem); columns <= widest; columns += 1) {
    const shape: number[] = [];
    const grid = built(cluster, columns, problem, shape);
    const key = shape.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    grids.push({ ...grid, placed: true });
  }
  return grids;
}

const place = (id: string, problem: Problem) => problem.clusters.get(id)?.place ?? { row: 0, at: 0 };

/** The clusters in this one that hold anything, by row and in order. */
function rowsIn(cluster: string, problem: Problem): string[][] {
  const held = (problem.children.get(cluster) ?? []).filter((id) => problem.members.has(id) || rowsIn(id, problem).length > 0);
  const rows = [...new Set(held.map((id) => place(id, problem).row))].sort((a, b) => a - b);
  return rows.map((row) => held.filter((id) => place(id, problem).row === row).sort((a, b) => place(a, problem).at - place(b, problem).at));
}

/** How many columns of boxes it takes with none of its parts more than this many boxes deep. */
function columnsAt(cluster: string, deep: number, problem: Problem): number {
  const rows = rowsIn(cluster, problem);
  if (rows.length === 0) return Math.max(1, Math.ceil((problem.members.get(cluster)?.length ?? 0) / deep));
  return Math.max(...rows.map((row) => across(row, deep, problem)));
}

const across = (row: readonly string[], deep: number, problem: Problem) => row.reduce((sum, id) => sum + columnsAt(id, deep, problem), 0);

/** As low as it can be drawn in this many columns; `shape` is told what every part came to. */
function built(cluster: string, columns: number, problem: Problem, shape: number[]): Grid {
  const gap = { x: problem.gap, y: problem.gap };
  const pad = problem.clusters.get(cluster)?.padding;
  const frame = { cluster, ...(pad ? { pad } : {}) };
  const rows = rowsIn(cluster, problem);
  if (rows.length === 0) {
    const members = problem.members.get(cluster) ?? [];
    const wide = Math.min(columns, members.length);
    shape.push(wide);
    return gridOf(latticeOf(members, wide, 'filled', problem, problem.glance / (10 * problem.clusters.size)).rows, gap, frame);
  }
  return gridOf(rows.map((row) => {
    let deep = 1;
    const deepest = Math.max(...row.map((id) => problem.ids.length + (problem.members.get(id)?.length ?? 0)));
    while (deep < deepest && across(row, deep, problem) > columns) deep += 1;
    return [gridOf([row.map((id) => built(id, columnsAt(id, deep, problem), problem, shape))], { x: gap.x + APART, y: gap.y })];
  }), { x: gap.x, y: gap.y + APART / 2 }, frame);
}
