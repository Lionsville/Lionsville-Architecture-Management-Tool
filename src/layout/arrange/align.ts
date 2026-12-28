// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Edges that nearly line up, made to: the same column of every band starts at
 * the same x, and the same row of every block on a shelf at the same y. The
 * gaps are opened block by block for the lines in each, so without this the
 * third column of one band stands ten pixels from the third of the next.
 */
import { boxGrids, lay, tracksOf, type Grid, type Sizes } from './grid';

/** One stretch of a line of tracks: a grid's columns or rows, and the gap to the next stretch. */
interface Stretch { grid: Grid; after?: { gaps: number[]; index: number } }

/** Tracks that follow each other, from a number of tracks in: what lines up is the n-th of each. */
export interface Line { stretches: Stretch[]; from: number }

/** What a grid of bands, or one grid alone, offers to line up on. */
export function linesOf(main: Grid): Line[] {
  if (!main.banded) return [{ stretches: [{ grid: main }], from: 0 }];
  return main.rows.map(([band]) => {
    const blocks = (band as Grid).rows[0] as Grid[];
    return { from: 0, stretches: blocks.map((grid, index) => ({ grid, ...(index < blocks.length - 1 ? { after: { gaps: (band as Grid).colGaps, index } } : {}) })) };
  });
}

export function alignColumns(lines: readonly Line[], sizes: Sizes, within = Infinity): number[] {
  return align(lines, (grid) => ({ lengths: tracksOf(grid, sizes).widths, gaps: grid.colGaps }), within);
}

function alignRows(lines: readonly Line[], sizes: Sizes, within: number): number[] {
  return align(lines, (grid) => ({ lengths: tracksOf(grid, sizes).heights, gaps: grid.rowGaps }), within);
}

/** Every gap widened until the n-th track of each line starts where the furthest of them does; where each then starts. */
function align(lines: readonly Line[], tracks: (grid: Grid) => { lengths: number[]; gaps: number[] }, within: number): number[] {
  const flat = lines.map(({ stretches, from }) => ({
    from,
    tracks: stretches.flatMap(({ grid, after }) => {
      const { lengths, gaps } = tracks(grid);
      return lengths.map((length, index) => ({ length, gap: index < gaps.length ? { gaps, index } : after }));
    }),
  }));
  const count = Math.max(0, ...flat.map((line) => line.from + line.tracks.length));
  const starts = [0];
  for (let track = 0; track + 1 < count; track += 1) {
    const here = flat.flatMap((line) => line.tracks[track - line.from] ?? []);
    const steps = here.flatMap(({ length, gap }) => (gap ? [length + gap.gaps[gap.index]] : []));
    const step = Math.max(0, ...steps);
    starts.push(starts[track] + step);
    if (step - Math.min(step, ...steps) > within) continue;
    for (const { length, gap } of here) if (gap) gap.gaps[gap.index] = step - length;
  }
  return starts;
}

/** Blocks whose tracks are further apart than this were not going to line up, and are left. */
const NEARLY = 60;

/**
 * Blocks that start on one level have their rows levelled, and blocks that
 * start on one left edge their columns, where they nearly are already.
 */
export function levelNeighbours(grid: Grid, sizes: Sizes): void {
  for (const axis of ['y', 'x'] as const) {
    const laid = lay(grid, sizes);
    const level = new Map<number, Grid[]>();
    for (const one of boxGrids(grid)) {
      const start = laid.cells.get(one)?.[axis][0] ?? 0;
      level.set(start, [...(level.get(start) ?? []), one]);
    }
    for (const blocks of level.values()) {
      if (blocks.length < 2) continue;
      const lines = blocks.map((block) => ({ stretches: [{ grid: block }], from: 0 }));
      if (axis === 'y') alignRows(lines, sizes, NEARLY);
      else alignColumns(lines, sizes, NEARLY);
    }
  }
}
