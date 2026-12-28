// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { Rect } from '../../model/types';
import { cornerOf } from './grid';
import { orderOf } from './order';
import { cornerAt, type Axis, type Path } from './paths';
import { settle, type Gap, type Slot } from './settle';
import { straighten } from './straighten';
import { CLEARANCE, GROUP_CLEARANCE, LANE, LANE_REACH } from './tuning';

/**
 * Gives every run its place across the channel it is in.
 *
 * The search leaves lines on tracks, several on one. Here each run becomes a slot
 * between the walls of its channel, with the place it would like best and an order
 * among the runs beside it (`order.ts`), and `settle.ts` finds the places. One axis at
 * a time, because moving the upright runs changes how far the level ones reach.
 */
const ROUNDS = 3;

interface Run {
  path: Path;
  k: number;
  low: number;
  high: number;
  slot: Slot;
}

export interface Boxes {
  /** Every box, and the one a line's end is at. */
  nodes: readonly Rect[];
  groups: readonly Rect[];
  rectOf(id: string): Rect | undefined;
}

export function assignLanes(paths: readonly Path[], boxes: Boxes): void {
  const place = (rounds: number) => {
    for (let round = 0; round < rounds; round++) {
      placeRuns(paths, boxes, 1);
      placeRuns(paths, boxes, 0);
    }
  };
  place(ROUNDS);
  if (straighten(paths, boxes.nodes, boxes.rectOf)) place(ROUNDS - 1);
}

function placeRuns(paths: readonly Path[], boxes: Boxes, axis: Axis): void {
  const runs: Run[] = [];
  const walls = wallsAcross(boxes, axis);
  for (const path of paths) {
    for (let k = 0; k < path.at.length; k++) {
      if (path.axes[k] !== axis) continue;
      const one = cornerAt(path, k - 1, path.at);
      const other = cornerAt(path, k + 1, path.at);
      const low = Math.min(one, other);
      const high = Math.max(one, other);
      runs.push({ path, k, low, high, slot: slotFor(path, k, axis, low, high, walls, boxes) });
    }
  }
  if (runs.every((run) => run.path.fixed)) return;
  const places = settle(runs.map((run) => run.slot), gapsBetween(runs));
  runs.forEach((run, index) => {
    if (!run.path.fixed) run.path.at[run.k] = places[index]!;
  });
}

/** A box as a wall: its extent along the runs, and its two faces across them. */
interface Wall {
  from: number;
  to: number;
  near: number;
  far: number;
  clearance: number;
  group: boolean;
}

function wallsAcross(boxes: Boxes, axis: Axis): Wall[] {
  const wall = (r: Rect, clearance: number, group: boolean): Wall => (axis === 0
    ? { from: r.x, to: r.x + r.width, near: r.y, far: r.y + r.height, clearance, group }
    : { from: r.y, to: r.y + r.height, near: r.x, far: r.x + r.width, clearance, group });
  return [...boxes.nodes.map((r) => wall(r, CLEARANCE, false)), ...boxes.groups.map((r) => wall(r, GROUP_CLEARANCE, true))];
}

function slotFor(
  path: Path, k: number, axis: Axis, low: number, high: number, walls: readonly Wall[], boxes: Boxes,
): Slot {
  const at = path.at[k]!;
  if (path.fixed) return { at, wish: at, weight: 1, low: at, high: at, lowClear: 0, highClear: 0, fixed: true };
  const slot: Slot = { at, wish: at, weight: 1, low: -Infinity, high: Infinity, lowClear: 0, highClear: 0, fixed: false };
  for (const wall of walls) {
    if (wall.to <= low - wall.clearance + 2 || wall.from >= high + wall.clearance - 2) continue;
    if (wall.group) narrowToGroup(slot, wall, at, low, high);
    else if (wall.far <= at) narrow(slot, wall.far, -Infinity, wall.clearance);
    else if (wall.near >= at) narrow(slot, -Infinity, wall.near, wall.clearance);
  }
  const last = path.at.length - 1;
  const source = k === 0 ? boxes.rectOf(path.sourceId) : undefined;
  const target = k === last ? boxes.rectOf(path.targetId) : undefined;
  for (const rect of [source, target]) {
    if (!rect) continue;
    const from = axis === 0 ? rect.y : rect.x;
    const length = axis === 0 ? rect.height : rect.width;
    narrow(slot, from, from + length, cornerOf(length));
  }
  // Boxes lying over one another can leave no room at all; the run then stays where it was found.
  if (slot.low > slot.high) Object.assign(slot, { low: at, high: at, lowClear: 0, highClear: 0 });
  if (source || target) wishForSide(slot, source, target, axis);
  else wishForBend(slot, path, k);
  return slot;
}

/** A group's border is a wall on the side the run is on, whichever side that is. */
function narrowToGroup(slot: Slot, wall: Wall, at: number, low: number, high: number): void {
  if (wall.to <= low || wall.from >= high) return;
  if (at <= wall.near) narrow(slot, -Infinity, wall.near, CLEARANCE);
  else if (at >= wall.far) narrow(slot, wall.far, -Infinity, CLEARANCE);
  else {
    narrow(slot, wall.near, -Infinity, wall.clearance);
    narrow(slot, -Infinity, wall.far, wall.clearance);
  }
}

/** Takes a tighter wall on either hand; an infinity says there is none on that one. */
function narrow(slot: Slot, low: number, high: number, clearance: number): void {
  if (Number.isFinite(low) && low + clearance > slot.low + slot.lowClear) {
    slot.low = low;
    slot.lowClear = clearance;
  }
  if (Number.isFinite(high) && high - clearance < slot.high - slot.highClear) {
    slot.high = high;
    slot.highClear = clearance;
  }
}

/** A run that meets a box wants the middle of its side, and a straight line the middle of what the two sides share. */
function wishForSide(slot: Slot, source: Rect | undefined, target: Rect | undefined, axis: Axis): void {
  const middle = (r: Rect) => (axis === 0 ? r.y + r.height / 2 : r.x + r.width / 2);
  const length = (r: Rect) => (axis === 0 ? r.height : r.width);
  slot.weight = 2;
  if (!source || !target) {
    slot.wish = middle((source ?? target)!);
    return;
  }
  slot.weight = 4;
  // The middle of the shorter side where the longer one reaches it: a small box under a wide one is met on its own middle.
  const small = length(source) <= length(target) ? source : target;
  const large = small === source ? target : source;
  const reaches = Math.abs(middle(small) - middle(large)) <= length(large) / 2 - cornerOf(length(large));
  slot.wish = reaches && length(large) > 1.25 * length(small) ? middle(small) : (slot.low + slot.high) / 2;
}

/**
 * A run between two bends. Where the line goes on the way it came the run may lie
 * anywhere between, and the middle of the open channel looks best; where the line
 * turns back it is shortest close in.
 */
function wishForBend(slot: Slot, path: Path, k: number): void {
  const at = path.at[k]!;
  const before = cornerAt(path, k - 2, path.at);
  const after = cornerAt(path, k + 2, path.at);
  const low = slot.low + slot.lowClear;
  const high = slot.high - slot.highClear;
  const inner = Math.min(before, after);
  const outer = Math.max(before, after);
  if (inner < at && outer > at) {
    slot.wish = (Math.max(low, inner) + Math.min(high, outer)) / 2;
    return;
  }
  slot.weight = 1.5;
  slot.wish = outer <= at ? Math.max(low, outer + LANE) : Math.min(high, inner - LANE);
}

/**
 * The gaps to keep: between each run and the ones next to it, wherever along the
 * channel that is. A walk down the channel holds the runs open there in order; a run
 * that opens is put between two, and one that ends leaves two that are now neighbours.
 * So there are about three gaps a run however many lie side by side.
 */
function gapsBetween(runs: readonly Run[]): Gap[] {
  const opening = runs.map((_, index) => index).sort((a, b) => runs[a]!.low - runs[b]!.low || a - b);
  const closing = [...opening].sort((a, b) => runs[a]!.high - runs[b]!.high || a - b);
  const gaps: Gap[] = [];
  const open: number[] = [];
  const keep = (before: number | undefined, after: number | undefined) => {
    if (before === undefined || after === undefined) return;
    const size = gapSize(runs[before]!, runs[after]!);
    if (size !== undefined) gaps.push({ before, after, size });
  };
  let closed = 0;
  const closeUpTo = (at: number) => {
    for (; closed < closing.length && runs[closing[closed]!]!.high + LANE_REACH <= at; closed++) {
      const place = open.indexOf(closing[closed]!);
      open.splice(place, 1);
      keep(open[place - 1], open[place]);
    }
  };
  for (const index of opening) {
    closeUpTo(runs[index]!.low);
    const place = placeAmong(runs, open, runs[index]!);
    open.splice(place, 0, index);
    keep(open[place - 1], index);
    keep(index, open[place + 1]);
  }
  closeUpTo(Infinity);
  return gaps;
}

/** Where a run goes among the ones beside it: where the fewest of them are on the wrong hand. */
function placeAmong(runs: readonly Run[], open: readonly number[], run: Run): number {
  let wrong = 0;
  let least = 0;
  let place = 0;
  open.forEach((other, index) => {
    wrong += compareRuns(runs[other]!, run) <= 0 ? -1 : 1;
    if (wrong < least) { least = wrong; place = index + 1; }
  });
  return place;
}

function compareRuns(a: Run, b: Run): number {
  if (a.slot.high <= b.slot.low) return -1;
  if (b.slot.high <= a.slot.low) return 1;
  if (a.path === b.path) return a.path.track[a.k]! - b.path.track[b.k]!;
  return orderOf(a.path, a.k, b.path, b.k);
}

function gapSize(before: Run, after: Run): number | undefined {
  if (before.path.fixed && after.path.fixed) return undefined;
  // Walled apart already, or the other way round: nothing to keep.
  if (before.slot.high + LANE <= after.slot.low || after.slot.high <= before.slot.low) return undefined;
  // The two halves of one step only have to stay on their own sides of it.
  return before.path === after.path && Math.abs(before.k - after.k) === 2 ? 0 : LANE;
}
