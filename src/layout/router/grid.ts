// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Rect } from '../../model/types';
import type { Path } from './paths';
import { CLEARANCE, CORNER, LANE, MIN_CLEARANCE } from './tuning';
import type { RouterGroup, RouterNode } from './types';

/**
 * The board as a grid of tracks, which is what the search walks.
 *
 * Between two neighbouring box edges every position is the same as any other as far
 * as boxes go, so an interval needs one track and not one per pixel. A wide interval
 * gets more, near its ends, so that the length of going round a box is about right.
 * Where on its interval a line really ends up is decided afterwards (`lanes.ts`).
 */
export interface Grid {
  xs: Float64Array;
  ys: Float64Array;
  nx: number;
  ny: number;
  /**
   * Per step, at `row * nx + column`: `[0]` from a column to the next one, `[1]` from
   * a row to the next one. How many boxes and groups the step runs through, how many
   * group borders it crosses, the free room across it, how near the nearer wall is,
   * and how many lines fit there on this track.
   */
  boxes: readonly [Uint16Array, Uint16Array];
  groups: readonly [Uint8Array, Uint8Array];
  borders: readonly [Uint8Array, Uint8Array];
  room: readonly [Float32Array, Float32Array];
  clear: readonly [Float32Array, Float32Array];
  fits: readonly [Uint8Array, Uint8Array];
}

/** Narrower than this no line fits, whatever it squeezes. */
const NARROWEST = 6;
const NARROW = 3 * CLEARANCE;
const WIDE = 120;

type Span = readonly [low: number, high: number];

const spanX = (r: Rect): Span => [r.x, r.x + r.width];
const spanY = (r: Rect): Span => [r.y, r.y + r.height];

/** How far from its corner an attachment stays, on a side this long. */
export const cornerOf = (length: number): number => Math.min(CORNER, length / 4);

/** The first index whose value is above `value`. */
export function above(values: Float64Array, value: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid]! > value) high = mid;
    else low = mid + 1;
  }
  return low;
}

function tracksFor(nodes: readonly Span[], groups: readonly Span[], runs: readonly number[]): Float64Array {
  const edges = [...new Set([...[...nodes, ...groups].flat(), ...runs])].sort((a, b) => a - b);
  if (edges.length === 0) return new Float64Array();
  const covered = [...nodes].sort((a, b) => a[0] - b[0]);
  const tracks: number[] = [edges[0]! - CLEARANCE];
  let next = 0;
  let reach = -Infinity;
  for (let i = 0; i + 1 < edges.length; i++) {
    const low = edges[i]!;
    const high = edges[i + 1]!;
    while (next < covered.length && covered[next]![0] <= low) reach = Math.max(reach, covered[next++]![1]);
    const width = high - low;
    if (width < NARROWEST) continue;
    const middle = (low + high) / 2;
    if (width <= NARROW || (width <= WIDE && reach >= high)) tracks.push(middle);
    else if (width <= WIDE) tracks.push(low + CLEARANCE, high - CLEARANCE);
    else tracks.push(low + CLEARANCE, middle, high - CLEARANCE);
  }
  tracks.push(edges[edges.length - 1]! + CLEARANCE);
  const placed = Float64Array.from(tracks);
  // A box no track runs into has nowhere for a line to attach: give it its middle.
  const missing = nodes.filter(([low, high]) => {
    const corner = cornerOf(high - low);
    const at = above(placed, low + corner);
    return !(at < placed.length && placed[at]! < high - corner);
  }).map(([low, high]) => (low + high) / 2);
  if (missing.length === 0) return placed;
  return Float64Array.from(new Set([...tracks, ...missing])).sort();
}

/** The grid of a board. A line that is drawn already bounds intervals as a box does, so that there is a track on either side of it. */
export function buildGrid(nodes: readonly RouterNode[], groups: readonly RouterGroup[], kept: readonly Path[]): Grid {
  const runs = (axis: 0 | 1) => kept.flatMap((path) => path.at.filter((_, k) => path.axes[k] === axis));
  const xs = tracksFor(nodes.map((n) => spanX(n.rect)), groups.map(spanX), runs(1));
  const ys = tracksFor(nodes.map((n) => spanY(n.rect)), groups.map(spanY), runs(0));
  const nx = xs.length;
  const ny = ys.length;
  const size = nx * ny;
  const grid: Grid = {
    xs, ys, nx, ny,
    boxes: [new Uint16Array(size), new Uint16Array(size)],
    groups: [new Uint8Array(size), new Uint8Array(size)],
    borders: [new Uint8Array(size), new Uint8Array(size)],
    room: [new Float32Array(size), new Float32Array(size)],
    clear: [new Float32Array(size), new Float32Array(size)],
    fits: [new Uint8Array(size), new Uint8Array(size)],
  };
  for (const node of nodes) count(grid, grid.boxes, node.rect);
  for (const group of groups) {
    count(grid, grid.groups, group);
    countBorders(grid, coverOf(grid, group));
  }
  measureRoom(grid, nodes, groups);
  return grid;
}

/** The tracks that run through the inside of a box, as index ranges with their ends left out. */
export interface Cover {
  column: number;
  pastColumn: number;
  row: number;
  pastRow: number;
}

export function coverOf(grid: Grid, rect: Rect): Cover {
  const [left, right] = spanX(rect);
  const [top, bottom] = spanY(rect);
  return {
    column: above(grid.xs, left), pastColumn: lastBelow(grid.xs, right) + 1,
    row: above(grid.ys, top), pastRow: lastBelow(grid.ys, bottom) + 1,
  };
}

/** Whether the step from (`i`, `j`) along `axis` runs through the covered box. */
export function covers(cover: Cover, axis: 0 | 1, i: number, j: number): boolean {
  return axis === 0
    ? j >= cover.row && j < cover.pastRow && i >= cover.column - 1 && i < cover.pastColumn
    : i >= cover.column && i < cover.pastColumn && j >= cover.row - 1 && j < cover.pastRow;
}

/** How many of the covered box's borders the step from (`i`, `j`) along `axis` crosses: 0, 1, or 2 where it passes right over. */
export function bordersOf(cover: Cover, axis: 0 | 1, i: number, j: number): number {
  if (!covers(cover, axis, i, j)) return 0;
  const [at, first, past] = axis === 0 ? [i, cover.column, cover.pastColumn] : [j, cover.row, cover.pastRow];
  return (at === first - 1 ? 1 : 0) + (at === past - 1 ? 1 : 0);
}

function countBorders(grid: Grid, cover: Cover): void {
  const { nx, borders } = grid;
  for (let j = cover.row; j < cover.pastRow; j++) {
    for (const i of [cover.column - 1, cover.pastColumn - 1]) if (i >= 0) borders[0][j * nx + i]!++;
  }
  for (let i = cover.column; i < cover.pastColumn; i++) {
    for (const j of [cover.row - 1, cover.pastRow - 1]) if (j >= 0) borders[1][j * nx + i]!++;
  }
}

/** Counts `rect` on every step that runs through its inside. */
function count(grid: Grid, counts: readonly [Uint16Array | Uint8Array, Uint16Array | Uint8Array], rect: Rect): void {
  const { nx } = grid;
  const { column, pastColumn, row, pastRow } = coverOf(grid, rect);
  for (let j = row; j < pastRow; j++) {
    for (let i = Math.max(0, column - 1); i < pastColumn; i++) counts[0][j * nx + i]!++;
  }
  for (let j = Math.max(0, row - 1); j < pastRow; j++) {
    for (let i = column; i < pastColumn; i++) counts[1][j * nx + i]!++;
  }
}

/** The last index whose value is below `value`, or -1. */
export function lastBelow(values: Float64Array, value: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (values[mid]! < value) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

/** The free width across every step, from what bounds it on one hand to what does on the other: a box, or the border of a group. */
function measureRoom(grid: Grid, nodes: readonly RouterNode[], groups: readonly RouterGroup[]): void {
  const { xs, ys, nx } = grid;
  const walls = (along: (r: Rect) => Span, across: (r: Rect) => Span): Wall[] => [
    ...nodes.map((n) => ({ along: along(n.rect), across: across(n.rect) })),
    ...groups.flatMap((g) => across(g).map((border) => ({ along: along(g), across: [border, border] as const }))),
  ];
  const level = walls(spanX, spanY);
  const upright = walls(spanY, spanX);
  const put = (axis: 0 | 1, step: number, { room, clear, tracks }: Room) => {
    grid.room[axis][step] = room;
    grid.clear[axis][step] = clear;
    grid.fits[axis][step] = linesIn(room, tracks);
  };
  roomAlong(xs, ys, level, (i, j, room) => put(0, j * nx + i, room));
  roomAlong(ys, xs, upright, (j, i, room) => put(1, j * nx + i, room));
}

/** How many of the lines that fit in a channel this wide are one track's share. */
function linesIn(room: number, tracks: number): number {
  const lanes = 1 + Math.max(0, Math.floor((room - 2 * MIN_CLEARANCE) / LANE));
  return Math.min(255, Math.max(1, Math.ceil(lanes / tracks)));
}

interface Wall {
  along: Span;
  across: Span;
}

/** What is free across a step: in all, to the nearer wall, and on how many tracks. */
interface Room {
  room: number;
  clear: number;
  tracks: number;
}

function roomAlong(
  along: Float64Array, across: Float64Array, walls: readonly Wall[],
  put: (step: number, track: number, room: Room) => void,
): void {
  const byLow = [...walls].sort((a, b) => a.across[0] - b.across[0]);
  const lows = new Float64Array(across.length);
  for (let step = 0; step + 1 < along.length; step++) {
    const here = byLow.filter((b) => b.along[0] < along[step + 1]! && b.along[1] > along[step]!);
    let next = 0;
    let low = -Infinity;
    for (let track = 0; track < across.length; track++) {
      while (next < here.length && here[next]!.across[0] <= across[track]!) low = Math.max(low, here[next++]!.across[1]);
      lows[track] = low;
    }
    let high = Infinity;
    let first = across.length - 1;
    next = here.length - 1;
    for (let track = across.length - 1; track >= 0; track--) {
      while (next >= 0 && here[next]!.across[0] >= across[track]!) high = here[next--]!.across[0];
      // The tracks of one channel are a run with the same box on either hand.
      if (track > first) continue;
      first = track;
      while (first > 0 && lows[first - 1] === lows[track] && !(next >= 0 && here[next]!.across[0] >= across[first - 1]!)) first--;
      const low = lows[track]!;
      for (let t = first; t <= track; t++) {
        put(step, t, { room: Math.max(0, high - low), clear: Math.min(across[t]! - low, high - across[t]!), tracks: track - first + 1 });
      }
      first--;
    }
  }
}
