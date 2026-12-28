// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { AttachSide, Point, Rect } from '../../model/types';
import { closestSides, routeEndLeg } from '../../model/floatingEdgeMath';

/** 0 = a horizontal run, whose position is a y; 1 = a vertical one, whose position is an x. */
export type Axis = 0 | 1;

/**
 * A line as the runs it is made of, in order and alternating between the axes.
 *
 * `track` is where the search put each run and never changes: which runs shared a
 * track, and which way each line turned off it, is what orders them side by side.
 * `at` is where the run is now, and is what `lanes.ts` moves.
 */
export interface Path {
  id: string;
  sourceId: string;
  targetId: string;
  axes: Axis[];
  track: number[];
  at: number[];
  /** Where the line meets each box along its first and last run: the coordinate of that side. */
  start: number;
  end: number;
  startSide: AttachSide;
  endSide: AttachSide;
  /** Drawn already: other lines make way for it and it for none. */
  fixed: boolean;
}

export const axisOf = (side: AttachSide): Axis => (side === 'left' || side === 'right' ? 0 : 1);

export function sideAt(rect: Rect, side: AttachSide): number {
  switch (side) {
    case 'left': return rect.x;
    case 'right': return rect.x + rect.width;
    case 'top': return rect.y;
    case 'bottom': return rect.y + rect.height;
  }
}

/** Where run `k` starts and stops along itself; -1 and the length are the two boxes. */
export const cornerAt = (path: Path, k: number, values: readonly number[]): number =>
  (k < 0 ? path.start : k >= values.length ? path.end : values[k]!);

/** The line as it will be drawn, both attachments included. */
export function pointsOf(path: Path): Point[] {
  const points: Point[] = [];
  for (let k = 0; k <= path.at.length; k++) {
    const before = cornerAt(path, k - 1, path.at);
    const here = cornerAt(path, k, path.at);
    // Point k lies on run k-1 and run k; the first and last on one run and a side.
    const axis = k < path.at.length ? path.axes[k]! : path.axes[k - 1]!;
    const onRun = k < path.at.length ? here : before;
    const along = k < path.at.length ? before : here;
    points.push(axis === 0 ? { x: along, y: onRun } : { x: onRun, y: along });
  }
  return points;
}

/** The polyline the renderer draws for a stored route. */
export function drawnLine(
  waypoints: readonly Point[], source: Rect, target: Rect, sides: { sourceSide?: AttachSide; targetSide?: AttachSide },
): Point[] {
  if (waypoints.length === 0) return straightLine(source, target, sides);
  const start = routeEndLeg(source, waypoints[0]!, sides.sourceSide);
  const end = routeEndLeg(target, waypoints[waypoints.length - 1]!, sides.targetSide);
  return [
    { x: start.anchor.x, y: start.anchor.y }, ...start.stubs, ...waypoints, ...[...end.stubs].reverse(), { x: end.anchor.x, y: end.anchor.y },
  ];
}

/** A line with no waypoints: side to side, stepped halfway where the two are not level. */
function straightLine(source: Rect, target: Rect, sides: { sourceSide?: AttachSide; targetSide?: AttachSide }): Point[] {
  const { sourceX, sourceY, targetX, targetY, sourcePosition } = closestSides(source, target, sides);
  const from = { x: sourceX, y: sourceY };
  const to = { x: targetX, y: targetY };
  if (from.x === to.x || from.y === to.y) return [from, to];
  if (axisOf(sourcePosition) === 0) {
    const x = (from.x + to.x) / 2;
    return [from, { x, y: from.y }, { x, y: to.y }, to];
  }
  const y = (from.y + to.y) / 2;
  return [from, { x: from.x, y }, { x: to.x, y }, to];
}

/** Two coordinates this close are one. */
const SAME = 0.5;

/**
 * A drawn line as fixed runs. A line somebody drew at an angle has no runs there: it
 * comes back as the pieces that do, each a path of its own.
 */
export function fixedPaths(id: string, points: readonly Point[]): Path[] {
  const paths: Path[] = [];
  let axes: Axis[] = [];
  let at: number[] = [];
  let first: Point | undefined;
  const close = (last: Point) => {
    if (first && at.length > 0) {
      const side = (axis: Axis): AttachSide => (axis === 0 ? 'left' : 'top');
      const along = (axis: Axis, p: Point) => (axis === 0 ? p.x : p.y);
      paths.push({
        id, sourceId: '', targetId: '', axes, at, track: [...at], fixed: true,
        start: along(axes[0]!, first), end: along(axes[axes.length - 1]!, last),
        startSide: side(axes[0]!), endSide: side(axes[axes.length - 1]!),
      });
    }
    axes = [];
    at = [];
    first = undefined;
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const level = Math.abs(a.y - b.y) <= SAME;
    const upright = Math.abs(a.x - b.x) <= SAME;
    if (level && upright) continue;
    if (!level && !upright) { close(a); continue; }
    first ??= a;
    const axis: Axis = level ? 0 : 1;
    if (axes[axes.length - 1] === axis) continue;
    axes.push(axis);
    at.push(level ? a.y : a.x);
  }
  close(points[points.length - 1]!);
  return paths;
}
