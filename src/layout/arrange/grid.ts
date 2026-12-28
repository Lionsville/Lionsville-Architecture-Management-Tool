// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What every arrangement is made of: a grid whose cells hold a box or another
 * grid. Rows share a top edge and columns a left one, and the room between two
 * of them is a number of its own, so it can be opened for exactly the lines
 * that run through it.
 */
import type { Insets, Frame } from './types';

export type Part = number | Grid;

export interface Grid {
  /** The cluster this is the inside of, where it is one: its rect is answered. */
  cluster?: string;
  pad: Insets;
  /** A band to a row: its columns line up from one band to the next. */
  banded?: boolean;
  /** Its parts stand where somebody put them, each with columns of its own. */
  placed?: boolean;
  /** Boxes ahead of the drawing or behind it: how many columns in it starts, where it stands on the drawing's own. */
  startsAt?: number;
  rows: (Part | undefined)[][];
  /** The room after each column but the last, and after each row but the last. */
  colGaps: number[];
  rowGaps: number[];
}

export const NO_PAD: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function gridOf(rows: (Part | undefined)[][], gap: { x: number; y: number }, extra: { cluster?: string; pad?: Insets } = {}): Grid {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return {
    pad: extra.pad ?? NO_PAD,
    rows,
    colGaps: new Array<number>(columns - 1).fill(gap.x),
    rowGaps: new Array<number>(Math.max(0, rows.length - 1)).fill(gap.y),
    ...(extra.cluster !== undefined ? { cluster: extra.cluster } : {}),
  };
}

/** A grid with the rows and columns nobody stands in taken out, and the gap beside each with them. */
export function trimmed(grid: Grid): Grid {
  const rowKept = grid.rows.map((row) => row.some((part) => part !== undefined));
  const columns = grid.colGaps.length + 1;
  const colKept = Array.from({ length: columns }, (_, col) => grid.rows.some((row) => row[col] !== undefined));
  if (rowKept.every(Boolean) && colKept.every(Boolean)) return grid;
  const gapsOf = (gaps: readonly number[], kept: readonly boolean[]) => {
    const left = kept.map((keep, index) => (keep ? index : -1)).filter((index) => index >= 0);
    return left.slice(0, -1).map((index) => gaps[index]);
  };
  return {
    ...grid,
    rows: grid.rows.filter((_, row) => rowKept[row]).map((row) => Array.from({ length: columns }, (_, col) => row[col]).filter((_, col) => colKept[col])),
    colGaps: gapsOf(grid.colGaps, colKept),
    rowGaps: gapsOf(grid.rowGaps, rowKept),
  };
}

export interface Sizes { width: ArrayLike<number>; height: ArrayLike<number> }
export interface Tracks { widths: number[]; heights: number[]; width: number; height: number }

/** How wide each column and how high each row comes out, and the whole with its padding. */
export function tracksOf(grid: Grid, sizes: Sizes): Tracks {
  const widths = new Array<number>(grid.colGaps.length + 1).fill(0);
  const heights = new Array<number>(grid.rows.length).fill(0);
  grid.rows.forEach((row, at) => row.forEach((part, col) => {
    if (part === undefined) return;
    const size = sizeOf(part, sizes);
    widths[col] = Math.max(widths[col], size.width);
    heights[at] = Math.max(heights[at], size.height);
  }));
  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  return {
    widths,
    heights,
    width: grid.pad.left + sum(widths) + sum(grid.colGaps) + grid.pad.right,
    height: grid.pad.top + sum(heights) + sum(grid.rowGaps) + grid.pad.bottom,
  };
}

export function sizeOf(part: Part, sizes: Sizes): { width: number; height: number } {
  return typeof part === 'number' ? { width: sizes.width[part], height: sizes.height[part] } : tracksOf(part, sizes);
}

/** The room between two rows or two columns, where it stands on the drawing. */
export interface Strip {
  grid: Grid;
  index: number;
  /** `h`: between two rows, so lines run along it from left to right. */
  along: 'h' | 'v';
  /** Across the strip: where it begins and ends. */
  from: number;
  to: number;
  /** Along it. */
  start: number;
  end: number;
}

export interface Laid {
  /** The top-left corner of every box, by node. */
  x: Float64Array;
  y: Float64Array;
  clusters: Map<string, Frame>;
  strips: Strip[];
  /** Every cell's own place, for a pool of places to trade between. */
  cells: Map<Grid, { x: number[]; y: number[]; widths: number[]; heights: number[] }>;
  width: number;
  height: number;
}

/** Where everything on this grid stands, with its corner at the origin. */
export function lay(grid: Grid, sizes: Sizes): Laid {
  const laid: Laid = {
    x: new Float64Array(sizes.width.length), y: new Float64Array(sizes.width.length),
    clusters: new Map(), strips: [], cells: new Map(), ...tracksOf(grid, sizes),
  };
  layAt(grid, 0, 0, sizes, laid);
  return laid;
}

function layAt(grid: Grid, left: number, top: number, sizes: Sizes, laid: Laid): void {
  const { widths, heights, width, height } = tracksOf(grid, sizes);
  if (grid.cluster !== undefined) laid.clusters.set(grid.cluster, { x: left, y: top, width, height });
  const inner = { left: left + grid.pad.left, top: top + grid.pad.top, right: left + width - grid.pad.right, bottom: top + height - grid.pad.bottom };
  const starts = (lengths: readonly number[], gaps: readonly number[], first: number) => {
    let at = first;
    return lengths.map((length, index) => {
      const start = at;
      at += length + (gaps[index] ?? 0);
      return start;
    });
  };
  const xs = starts(widths, grid.colGaps, inner.left);
  const ys = starts(heights, grid.rowGaps, inner.top);
  laid.cells.set(grid, { x: xs, y: ys, widths, heights });
  grid.colGaps.forEach((gap, index) => {
    const from = xs[index] + widths[index];
    laid.strips.push({ grid, index, along: 'v', from, to: from + gap, start: inner.top, end: inner.bottom });
  });
  grid.rowGaps.forEach((gap, index) => {
    const from = ys[index] + heights[index];
    laid.strips.push({ grid, index, along: 'h', from, to: from + gap, start: inner.left, end: inner.right });
  });
  grid.rows.forEach((row, at) => row.forEach((part, col) => {
    if (part === undefined) return;
    if (typeof part === 'number') {
      laid.x[part] = xs[col];
      laid.y[part] = ys[at];
    } else layAt(part, xs[col], ys[at], sizes, laid);
  }));
}

/** Every grid whose cells hold boxes and nothing else: where boxes may trade places. */
export function boxGrids(grid: Grid): Grid[] {
  const parts = grid.rows.flat().filter((part) => part !== undefined);
  if (parts.every((part) => typeof part === 'number')) return [grid];
  return parts.flatMap((part) => (typeof part === 'number' ? [] : boxGrids(part)));
}

const within = (grid: Grid, change: (inner: Grid) => Grid): Part[][] =>
  grid.rows.map((row) => Array.from(row, (part) => (typeof part === 'object' ? change(part) : part))) as Part[][];

/** The grid again, with nothing in it shared: the rows and the gaps of a candidate are written to. */
export function copied(grid: Grid): Grid {
  return { ...grid, rows: within(grid, copied), colGaps: [...grid.colGaps], rowGaps: [...grid.rowGaps] };
}

/** {@link trimmed}, all the way down. */
export function tidied(grid: Grid): Grid {
  return trimmed({ ...grid, rows: within(grid, tidied) });
}
