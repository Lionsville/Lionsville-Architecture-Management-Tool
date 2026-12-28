// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Point } from '../model/types';

/**
 * Where two lines cross, the level one hops over the upright one in a half arc.
 *
 * Without the hop a crossing and a junction are the same picture, and a reader has to
 * guess. Pure geometry over the lines as drawn, so any renderer can use it.
 */

/** A line as it is drawn: every point, both ends included. */
export interface DrawnLine {
  id: string;
  points: readonly Point[];
}

/** One hop: on which leg of the line, where, and how wide. */
export interface LineJump {
  /** The leg from `points[segment]` to the next point. */
  segment: number;
  at: Point;
  /** Half the width of the hop. */
  r: number;
}

/** A leg this far off level or upright is drawn at an angle, and hops over nothing. */
const SQUARE = 0.5;
const RADIUS = 6;
/** Hops this much nearer than two radii are drawn as one. */
const APART = 2;
/** A leg that ends this near the other meets it and does not cross it. */
const NO_ENDS_WITHIN = 1;

interface Leg {
  line: number;
  segment: number;
  /** Where it is across itself: a y for a level leg, an x for an upright one. */
  at: number;
  low: number;
  high: number;
}

const NO_JUMPS: readonly LineJump[] = [];

/**
 * Every hop, by the line that makes it. A line without one is absent.
 *
 * Only true crossings count: two legs that meet at the end of either (a shared box, a
 * bend resting on another line) or run along one another do not cross.
 */
export function lineJumps(
  lines: readonly DrawnLine[], options: { radius?: number } = {},
): ReadonlyMap<string, readonly LineJump[]> {
  const r = options.radius ?? RADIUS;
  const level: Leg[] = [];
  const upright: Leg[] = [];
  lines.forEach(({ points }, line) => {
    for (let segment = 0; segment + 1 < points.length; segment++) {
      const a = points[segment]!;
      const b = points[segment + 1]!;
      const flat = Math.abs(a.y - b.y) <= SQUARE;
      const steep = Math.abs(a.x - b.x) <= SQUARE;
      if (flat === steep) continue;
      if (flat) level.push({ line, segment, at: (a.y + b.y) / 2, low: Math.min(a.x, b.x), high: Math.max(a.x, b.x) });
      else upright.push({ line, segment, at: (a.x + b.x) / 2, low: Math.min(a.y, b.y), high: Math.max(a.y, b.y) });
    }
  });
  const jumps = new Map<string, LineJump[]>();
  sweep(level, upright, (over, under) => {
    if (over.line === under.line) return;
    const { id } = lines[over.line]!;
    const jump = { segment: over.segment, at: { x: under.at, y: over.at }, r };
    const held = jumps.get(id);
    if (held) held.push(jump);
    else jumps.set(id, [jump]);
  });
  for (const held of jumps.values()) held.sort((a, b) => a.segment - b.segment || a.at.x - b.at.x);
  return jumps;
}

/** Walks from top to bottom with the upright legs that are open there in order of x, and asks each level leg what it meets. */
function sweep(level: Leg[], upright: Leg[], meet: (over: Leg, under: Leg) => void): void {
  const byTop = [...upright].sort((a, b) => a.low - b.low);
  const byEnd = [...upright].sort((a, b) => a.high - b.high);
  const open: Leg[] = [];
  const place = (at: number): number => {
    let low = 0;
    let high = open.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (open[mid]!.at < at) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  let opened = 0;
  let closed = 0;
  for (const over of [...level].sort((a, b) => a.at - b.at)) {
    while (opened < byTop.length && byTop[opened]!.low < over.at - NO_ENDS_WITHIN) {
      const leg = byTop[opened++]!;
      if (leg.high > over.at + NO_ENDS_WITHIN) open.splice(place(leg.at), 0, leg);
    }
    while (closed < byEnd.length && byEnd[closed]!.high <= over.at + NO_ENDS_WITHIN) {
      const leg = byEnd[closed++]!;
      const at = open.indexOf(leg, place(leg.at));
      if (at >= 0) open.splice(at, 1);
    }
    for (let k = place(over.low + NO_ENDS_WITHIN); k < open.length && open[k]!.at < over.high - NO_ENDS_WITHIN; k++) {
      meet(over, open[k]!);
    }
  }
}

/** A stretch of a leg drawn as a hop: from one side of what it hops over to the other. */
interface Hop {
  from: number;
  to: number;
  height: number;
}

/**
 * The line as an SVG path: its corners rounded, and a half arc up over every hop.
 *
 * Without hops this is `roundedPolylinePath` (`model/routes.ts`) to the letter. Hops
 * nearer than their own width become one wide, flat hop, and a hop with no room
 * between itself and a corner or an end is left out.
 */
export function pathWithJumps(points: readonly Point[], cornerRadius: number, jumps: readonly LineJump[] = NO_JUMPS): string {
  if (points.length === 0) return '';
  let path = `M ${points[0]!.x},${points[0]!.y}`;
  if (points.length === 1) return path;
  const cuts = points.map((_, i) => cornerCut(points, i, cornerRadius));
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!;
    const to = points[i]!;
    for (const hop of hopsOn(jumps, i - 1, from, to, cuts[i - 1]!, cuts[i]!)) {
      const y = from.y;
      // Always up: clockwise when drawn to the right, the other way when drawn to the left.
      const sweepFlag = to.x > from.x ? 1 : 0;
      path += ` L ${hop.from},${y} A ${Math.abs(hop.to - hop.from) / 2},${hop.height} 0 0 ${sweepFlag} ${hop.to},${y}`;
    }
    const cut = cuts[i]!;
    if (cut === 0) {
      path += ` L ${to.x},${to.y}`;
      continue;
    }
    const next = points[i + 1]!;
    const inLen = Math.hypot(to.x - from.x, to.y - from.y);
    const outLen = Math.hypot(next.x - to.x, next.y - to.y);
    path += ` L ${to.x - ((to.x - from.x) / inLen) * cut},${to.y - ((to.y - from.y) / inLen) * cut}`
      + ` Q ${to.x},${to.y} ${to.x + ((next.x - to.x) / outLen) * cut},${to.y + ((next.y - to.y) / outLen) * cut}`;
  }
  return path;
}

/** How much of the legs either side the rounding of corner `i` takes; 0 where it is not rounded. */
function cornerCut(points: readonly Point[], i: number, radius: number): number {
  if (i === 0 || i === points.length - 1) return 0;
  const [prev, corner, next] = [points[i - 1]!, points[i]!, points[i + 1]!];
  const inLen = Math.hypot(corner.x - prev.x, corner.y - prev.y);
  const outLen = Math.hypot(next.x - corner.x, next.y - corner.y);
  const r = Math.min(radius, inLen / 2, outLen / 2);
  return r < 0.5 ? 0 : r;
}

/** The hops of one leg in drawing order, those too near one another drawn as one, and none over a corner or an end. */
function hopsOn(jumps: readonly LineJump[], segment: number, from: Point, to: Point, cutFrom: number, cutTo: number): Hop[] {
  const here = jumps.filter((jump) => jump.segment === segment);
  if (here.length === 0) return [];
  const right = to.x > from.x;
  const low = Math.min(from.x, to.x) + (right ? cutFrom : cutTo);
  const high = Math.max(from.x, to.x) - (right ? cutTo : cutFrom);
  const merged: Hop[] = [];
  for (const { at, r } of [...here].sort((a, b) => a.at.x - b.at.x)) {
    if (at.x - r < low || at.x + r > high) continue;
    const last = merged[merged.length - 1];
    if (last && at.x - r < last.to + APART) last.to = Math.max(last.to, at.x + r);
    else merged.push({ from: at.x - r, to: at.x + r, height: r });
  }
  return right ? merged : merged.reverse().map(({ from: a, to: b, height }) => ({ from: b, to: a, height }));
}
