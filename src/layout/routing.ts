// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Point, Rect } from '../model/types';
import type { EdgeLabelSize } from './edgeLabelSize';
import { rectIntersectsRect } from './geometry';

/**
 * Where a routed line's label goes.
 *
 * The router knows nothing of labels, and no line moves for one: lanes are 14 px apart,
 * and a label looks for the best free spot along the line it has.
 */

/** Centre point of a rect. */
export function rectCentre(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** True when `p` lies inside `r`. */
export function rectContainsPoint(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/** Clearance (px) a routed line keeps from a box where there is room. */
export { CLEARANCE as ROUTE_CLEARANCE } from './router';
/** Gap (px) a label keeps from boxes and group borders where there is room. */
export const LABEL_MARGIN = 12;
/** Gap (px) between two labels. */
export const LABEL_GAP = 6;

/** What a spot costs, in px of distance from the middle of the line. */
const COST = {
  onBox: 8000,
  onLabel: 5000,
  onGroup: 6000,
  /**
   * Against one, falling off to nothing at {@link LABEL_MARGIN}. Under a group a label
   * reads as the group's; beside a box it is only tight, and the first px cost little.
   */
  nearGroup: 4000,
  nearBox: 2000,
  /** Over somebody else's line, which then reads as running into the label. */
  onLine: 160,
  /** Sticking out past the end of the run it is on, over a bend or a box. */
  pastRun: 200,
  /** On an upright run, where a label hides little of its own line but lies across every lane beside it. */
  upright: 60,
  /** Per px a run is shorter than the line's longest one. */
  shorter: 0.4,
} as const;

/** What {@link labelSpotFor} looks at besides the line itself. */
export interface LabelSurroundings {
  /** Every box on the board. */
  boxes: readonly Rect[];
  /** The group boxes the line does not live in: a label on one reads as the group's. */
  groups: readonly Rect[];
  /** Labels that have their place already. */
  labels: readonly Rect[];
  /** The other lines, as drawn. */
  lines: readonly (readonly Point[])[];
}

/** Px between the spots tried along a run, and the most tried on one. */
const STEP = 12;
const MOST_SPOTS = 48;

/**
 * The best spot for a label of `size` on `line` (as drawn, both ends included): clear of
 * boxes, groups and other labels, then of other lines, then on a long run, then near
 * the middle of the line. A line too short for any of that still
 * gets the least bad spot, so a label is never left to land where it covers a box
 * while a better place was there. Undefined only for a line of no length.
 */
export function labelSpotFor(size: EdgeLabelSize, line: readonly Point[], around: LabelSurroundings): Point | undefined {
  const runs: { from: Point; to: Point; length: number; before: number }[] = [];
  let total = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const from = line[i]!;
    const to = line[i + 1]!;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    runs.push({ from, to, length, before: total });
    total += length;
  }
  if (total < 1) return undefined;
  const longest = Math.max(...runs.map((run) => run.length));
  let best: Point | undefined;
  let least = Infinity;
  for (const { from, to, length, before } of runs) {
    if (length < 1) continue;
    const near = nearby(around, from, to, size);
    const upright = Math.abs(to.y - from.y) > Math.abs(to.x - from.x);
    const extent = upright ? size.height : size.width;
    const onRun = (upright ? COST.upright : 0) + COST.shorter * (longest - length);
    const spotAt = (at: number): Point => ({ x: from.x + ((to.x - from.x) * at) / length, y: from.y + ((to.y - from.y) * at) / length });
    const costAt = (at: number): number => {
      const past = Math.max(0, extent / 2 - at, at + extent / 2 - length);
      return onRun + Math.abs(before + at - total / 2) + (past > 0 ? COST.pastRun + past : 0) + costOf(labelRect(spotAt(at), size), near);
    };
    const { at, cost } = cheapest(length, costAt);
    if (cost < least - 0.001) {
      least = cost;
      best = spotAt(at);
    }
  }
  return best;
}

/** The cheapest place along a run: spots at even steps from its middle, and then finer steps about the best of them. */
function cheapest(length: number, costAt: (at: number) => number): { at: number; cost: number } {
  const spots = Math.min(MOST_SPOTS, Math.max(2, 2 * Math.ceil(length / STEP / 2)));
  let at = length / 2;
  let cost = costAt(at);
  const look = (there: number) => {
    if (there < 0 || there > length) return;
    const found = costAt(there);
    if (found < cost - 0.001) { cost = found; at = there; }
  };
  for (let k = 0; k <= spots; k++) look((length * k) / spots);
  for (let step = length / spots / 2; step >= 0.5; step /= 2) {
    const middle = at;
    look(middle - step);
    look(middle + step);
  }
  return { at, cost };
}

/** The rect a label takes, centred on `at`. */
export function labelRect(at: Point, size: EdgeLabelSize): Rect {
  return { x: at.x - size.width / 2, y: at.y - size.height / 2, width: size.width, height: size.height };
}

/** The part of the surroundings a label anywhere on this run could touch, with the lines as thin rects. */
function nearby(around: LabelSurroundings, from: Point, to: Point, size: EdgeLabelSize): Record<keyof LabelSurroundings, Rect[]> {
  const reach: Rect = {
    x: Math.min(from.x, to.x) - size.width / 2, y: Math.min(from.y, to.y) - size.height / 2,
    width: Math.abs(to.x - from.x) + size.width, height: Math.abs(to.y - from.y) + size.height,
  };
  const within = (rects: readonly Rect[]) => rects.filter((r) => rectIntersectsRect(reach, r, LABEL_MARGIN));
  const lines: Rect[] = [];
  for (const line of around.lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const thin = { x: Math.min(a.x, b.x) - 0.5, y: Math.min(a.y, b.y) - 0.5, width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
      if (rectIntersectsRect(reach, thin)) lines.push(thin);
    }
  }
  return { boxes: within(around.boxes), groups: within(around.groups), labels: within(around.labels), lines };
}

function costOf(label: Rect, near: Record<keyof LabelSurroundings, Rect[]>): number {
  let cost = 0;
  for (const box of near.boxes) cost += rectIntersectsRect(label, box) ? COST.onBox : COST.nearBox * closeness(label, box) ** 2;
  for (const group of near.groups) cost += rectIntersectsRect(label, group) ? COST.onGroup : COST.nearGroup * closeness(label, group);
  for (const other of near.labels) if (rectIntersectsRect(label, other, LABEL_GAP)) cost += COST.onLabel;
  for (const line of near.lines) if (rectIntersectsRect(label, line)) cost += COST.onLine;
  return cost;
}

/** 1 where two rects touch, falling to 0 where they are {@link LABEL_MARGIN} apart. */
function closeness(a: Rect, b: Rect): number {
  const gap = Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);
  return Math.max(0, 1 - gap / LABEL_MARGIN);
}
