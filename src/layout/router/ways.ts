// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { AttachSide, Point, Rect } from '../../model/types';
import { above, bordersOf, cornerOf, coverOf, covers, lastBelow, type Cover, type Grid } from './grid';
import { Heap } from './heap';
import { axisOf, sideAt, type Axis } from './paths';
import { CLEARANCE, COST, LANE, MIN_CLEARANCE } from './tuning';

/** One line to find a way for, with everything about its two ends worked out once. */
export interface Trip {
  id: string;
  sourceId: string;
  targetId: string;
  source: Rect;
  target: Rect;
  sourceSides: readonly AttachSide[];
  targetSides: readonly AttachSide[];
  /** What it may run through: the groups its ends are in, and boxes an end lies inside of. */
  openGroups: readonly Cover[];
  openBoxes: readonly Cover[];
}

/** A way over the grid: the vertices in order, and the side it leaves and arrives by. */
export interface Way {
  vertices: Int32Array;
  startSide: AttachSide;
  endSide: AttachSide;
  /** The cost it was found at. */
  cost: number;
}

/** A place a line may leave or reach a box: the vertex just outside, on one of the tracks that meet the side. */
interface Port {
  vertex: number;
  side: AttachSide;
  cost: number;
}

/** How far a hasty search leans toward its target: a way found is at most this much longer than the best. */
const HASTE = 1.5;

/**
 * What a search looks at. `careful`: everything. `hasty`: the boxes, and not the other
 * lines, which takes a small part of the steps. `following`: the boxes and the course a
 * line had before, whatever crosses it.
 */
type Mood = 'careful' | 'hasty' | 'following';

/** What a px off the course costs a search that follows one, besides itself; and leaving or arriving by another side. */
const ASTRAY = 2;
const OTHER_SIDE = 400;

export class WayFinder {
  /** Steps taken in all, which is what a pass's work limit counts. */
  steps = 0;

  /** Lines on every step, and at every vertex the ends of the steps that meet there, by axis. */
  private readonly lines: readonly [Float32Array, Float32Array];
  private readonly ends: readonly [Float32Array, Float32Array];
  /** What each step costs before anybody else's line is looked at, except for being in a group. */
  private readonly ground: readonly [Float64Array, Float64Array];
  private readonly heap = new Heap();
  private readonly spent: Float64Array;
  private readonly from: Int32Array;
  private readonly seen: Int32Array;
  private readonly goal: Int32Array;
  private turn = 0;
  private mood: Mood = 'careful';
  /** By step, the search that found it on the course it follows. */
  private readonly course: readonly [Int32Array, Int32Array];
  private readonly grid: Grid;

  constructor(grid: Grid) {
    const size = grid.nx * grid.ny;
    this.grid = grid;
    this.lines = [new Float32Array(size), new Float32Array(size)];
    this.ends = [new Float32Array(size), new Float32Array(size)];
    this.ground = [new Float64Array(size), new Float64Array(size)];
    this.spent = new Float64Array(2 * size);
    this.from = new Int32Array(2 * size);
    this.seen = new Int32Array(2 * size);
    this.goal = new Int32Array(2 * size);
    this.course = [new Int32Array(size), new Int32Array(size)];
    this.pave();
  }

  private pave(): void {
    const { nx, ny, xs, ys, boxes, room, clear } = this.grid;
    for (const axis of [0, 1] as const) {
      for (let j = 0; j < ny - axis; j++) {
        for (let i = 0; i < nx - 1 + axis; i++) {
          const step = j * nx + i;
          const length = axis === 0 ? xs[i + 1]! - xs[i]! : ys[j + 1]! - ys[j]!;
          const through = boxes[axis][step]!;
          let cost = length;
          if (through > 0) cost += through * (COST.throughBox + COST.throughBoxPerPx * length);
          else if (room[axis][step]! < 2 * MIN_CLEARANCE) cost += COST.tight + COST.tightPerPx * length;
          else if (clear[axis][step]! < MIN_CLEARANCE) cost += COST.graze + COST.grazePerPx * length;
          else if (room[axis][step]! < 2 * CLEARANCE) cost += COST.snugPerPx * length;
          this.ground[axis][step] = cost;
        }
      }
    }
  }

  /** Adds something to cross on a step: a line that is drawn already and is on no track. */
  obstruct(axis: Axis, step: number, lines: number): void {
    this.ground[axis][step]! += lines * COST.crossing;
  }

  /** Puts a line on the board (`by` 1), takes it off (-1), or half lifts it. */
  mark(way: Way, by: number): void {
    const { vertices } = way;
    const { nx } = this.grid;
    this.ends[axisOf(way.startSide)][vertices[0]!]! += by;
    this.ends[axisOf(way.endSide)][vertices[vertices.length - 1]!]! += by;
    for (let k = 0; k + 1 < vertices.length; k++) {
      const a = vertices[k]!;
      const b = vertices[k + 1]!;
      const axis = Math.abs(a - b) === nx && nx > 1 ? 1 : 0;
      this.lines[axis][Math.min(a, b)]! += by;
      this.ends[axis][a]! += by;
      this.ends[axis][b]! += by;
    }
  }

  /** Lifts the lines a trip shares an end with for as long as `work` takes. */
  among<T>(siblings: readonly Way[], work: () => T): T {
    for (const way of siblings) this.mark(way, COST.sibling - 1);
    const answer = work();
    for (const way of siblings) this.mark(way, 1 - COST.sibling);
    return answer;
  }

  /** What stepping along `axis` over `step` costs `trip`, with the lines as they are now. */
  private stepCost(trip: Trip, axis: Axis, step: number, a: number, b: number): number {
    const { grid } = this;
    let cost = this.ground[axis][step]!;
    if (this.mood === 'following' && this.course[axis][step] !== this.turn) cost += ASTRAY * this.ground[axis][step]!;
    if (this.mood === 'careful') {
      // A line through a vertex has two steps there and one that turns has one, so passing over
      // the first costs a crossing and running onto a line, which may or may not cross it, half.
      const across = this.ends[1 - axis]!;
      cost += 0.25 * COST.crossing * (across[a]! + across[b]!);
      const over = this.lines[axis][step]! + 1 - grid.fits[axis][step]!;
      if (over > 0.5) cost += over * (COST.full + COST.fullPerPx * Math.min(400, this.ground[axis][step]!));
    }
    if (grid.groups[axis][step]! > 0 || (grid.boxes[axis][step]! > 0 && trip.openBoxes.length > 0)) {
      cost += this.throughCost(trip, axis, step);
    }
    return cost;
  }

  private throughCost(trip: Trip, axis: Axis, step: number): number {
    const { nx, xs, ys, groups, borders, boxes } = this.grid;
    const i = step % nx;
    const j = (step - i) / nx;
    const length = axis === 0 ? xs[i + 1]! - xs[i]! : ys[j + 1]! - ys[j]!;
    let strange = groups[axis][step]!;
    let crossed = borders[axis][step]!;
    for (const open of trip.openGroups) {
      if (!covers(open, axis, i, j)) continue;
      strange--;
      crossed -= bordersOf(open, axis, i, j);
    }
    let free = 0;
    if (boxes[axis][step]! > 0) for (const open of trip.openBoxes) if (covers(open, axis, i, j)) free++;
    return strange * COST.throughGroupPerPx * length + crossed * COST.groupBorder - free * (COST.throughBox + COST.throughBoxPerPx * length);
  }

  /** The places a line may meet `rect`, on the sides it may use. */
  private ports(trip: Trip, rect: Rect, sides: readonly AttachSide[], crowd: SideCrowd): Port[] {
    const { xs, ys, nx, ny, boxes } = this.grid;
    const ports: Port[] = [];
    for (const side of sides) {
      const level = axisOf(side) === 0;
      const tracks = level ? ys : xs;
      const across = level ? xs : ys;
      const low = level ? rect.y : rect.x;
      const length = level ? rect.height : rect.width;
      const outward = side === 'right' || side === 'bottom';
      const edge = sideAt(rect, side);
      const out = outward ? above(across, edge) : lastBelow(across, edge);
      if (out < 0 || out >= (level ? nx : ny)) continue;
      const corner = cornerOf(length);
      const crowded = Math.max(0, crowd(rect, side) + 1 - Math.max(1, Math.floor((length - 2 * corner) / LANE) + 1));
      for (let t = above(tracks, low + corner - 0.01); t < tracks.length && tracks[t]! < low + length - corner + 0.01; t++) {
        const vertex = level ? t * nx + out : out * nx + t;
        const step = outward ? vertex - (level ? 1 : nx) : vertex;
        const axis = level ? 0 : 1;
        const inTheWay = step < 0 ? 0 : Math.max(0, boxes[axis][step]! - 1 - this.openAt(trip, axis, step));
        ports.push({
          vertex, side,
          cost: Math.abs(across[out]! - edge) + COST.offCentre * Math.abs(tracks[t]! - low - length / 2)
            + crowded * COST.fullSide + inTheWay * COST.throughBox,
        });
      }
    }
    return ports;
  }

  private openAt(trip: Trip, axis: Axis, step: number): number {
    const i = step % this.grid.nx;
    const j = (step - i) / this.grid.nx;
    return trip.openBoxes.filter((open) => covers(open, axis, i, j)).length;
  }

  /**
   * The cheapest way from box to box, or undefined when the board has no room for
   * one at all (a box with no track beside it). A `hasty` search is for a pass that is
   * out of work.
   */
  find(trip: Trip, crowd: SideCrowd, hasty = false): Way | undefined {
    this.mood = hasty ? 'hasty' : 'careful';
    this.turn++;
    return this.between(trip, this.ports(trip, trip.source, trip.sourceSides, crowd), this.ports(trip, trip.target, trip.targetSides, crowd));
  }

  /** The way over this grid nearest to `line`, a line as it was drawn when the boxes may have stood a little otherwise. */
  follow(trip: Trip, line: readonly Point[]): Way | undefined {
    this.mood = 'following';
    this.turn++;
    this.chart(line);
    const nobody: SideCrowd = () => 0;
    const toward = (ports: Port[], side: AttachSide | undefined) =>
      ports.map((port) => (port.side === side ? port : { ...port, cost: port.cost + OTHER_SIDE }));
    const last = line.length - 1;
    return this.between(
      trip,
      toward(this.ports(trip, trip.source, trip.sourceSides, nobody), sideToward(line[0]!, line[1]!)),
      toward(this.ports(trip, trip.target, trip.targetSides, nobody), sideToward(line[last]!, line[last - 1]!)),
    );
  }

  /** Notes the steps nearest to each run of a line. */
  private chart(line: readonly Point[]): void {
    const { xs, ys, nx } = this.grid;
    for (let k = 0; k + 1 < line.length; k++) {
      const [a, b] = [line[k]!, line[k + 1]!];
      const axis: Axis = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x) ? 0 : 1;
      const [along, across] = axis === 0 ? [xs, ys] : [ys, xs];
      const [from, to, at] = axis === 0 ? [a.x, b.x, a.y] : [a.y, b.y, a.x];
      const track = nearest(across, at);
      const past = Math.min(along.length - 1, above(along, Math.max(from, to)));
      for (let s = Math.max(0, lastBelow(along, Math.min(from, to))); s < past; s++) {
        this.course[axis][axis === 0 ? track * nx + s : s * nx + track] = this.turn;
      }
    }
  }

  /** What a way costs with the lines as they are now, as {@link find} would count it. */
  price(trip: Trip, way: Way, crowd: SideCrowd): number {
    this.mood = 'careful';
    const { vertices } = way;
    const { nx } = this.grid;
    const portCost = (rect: Rect, side: AttachSide, vertex: number) =>
      this.ports(trip, rect, [side], crowd).find((port) => port.vertex === vertex)?.cost ?? Infinity;
    let cost = portCost(trip.source, way.startSide, vertices[0]!) + portCost(trip.target, way.endSide, vertices[vertices.length - 1]!);
    let axis = axisOf(way.startSide);
    const turnTo = (next: Axis) => { if (next !== axis) cost += COST.bend; axis = next; };
    for (let k = 0; k + 1 < vertices.length; k++) {
      const [a, b] = [Math.min(vertices[k]!, vertices[k + 1]!), Math.max(vertices[k]!, vertices[k + 1]!)];
      turnTo(b - a === nx ? 1 : 0);
      cost += this.stepCost(trip, axis, a, a, b);
    }
    turnTo(axisOf(way.endSide));
    return cost;
  }

  private between(trip: Trip, starts: readonly Port[], goals: readonly Port[]): Way | undefined {
    if (starts.length === 0 || goals.length === 0) return undefined;
    this.heap.clear();
    const { spent, from, seen, goal, heap, turn } = this;
    const base = turn * 2;
    goals.forEach((port, index) => {
      goal[port.vertex * 2 + axisOf(port.side)] = index + 1;
    });
    const ahead = this.estimator(trip);
    starts.forEach((port, index) => {
      const state = port.vertex * 2 + axisOf(port.side);
      if (seen[state]! >= base && spent[state]! <= port.cost) return;
      seen[state] = base;
      spent[state] = port.cost;
      from[state] = -1 - index;
      heap.push(port.cost + ahead(state), state);
    });
    let best = Infinity;
    let bestState = -1;
    while (heap.size > 0 && heap.top() < best) {
      const state = heap.pop();
      if (seen[state] === base + 1) continue;
      seen[state] = base + 1;
      this.steps++;
      const port = goal[state]!;
      if (port > 0 && spent[state]! + goals[port - 1]!.cost < best) {
        best = spent[state]! + goals[port - 1]!.cost;
        bestState = state;
      }
      this.spread(trip, state, base, ahead);
    }
    const endSide = bestState < 0 ? undefined : goals[goal[bestState]! - 1]!.side;
    for (const port of goals) goal[port.vertex * 2 + axisOf(port.side)] = 0;
    if (endSide === undefined) return undefined;
    return this.wayBack(bestState, starts, endSide, best);
  }

  /** Looks one step on from `state`: both ways along its axis, and a turn on the spot. */
  private spread(trip: Trip, state: number, base: number, ahead: (state: number) => number): void {
    const { nx, ny } = this.grid;
    const axis = (state & 1) as Axis;
    const vertex = state >> 1;
    const i = vertex % nx;
    const here = this.spent[state]!;
    this.reach(state ^ 1, here + COST.bend, state, base, ahead);
    const stride = axis === 0 ? 1 : nx;
    if (axis === 0 ? i + 1 < nx : vertex + nx < nx * ny) {
      this.reach(state + 2 * stride, here + this.stepCost(trip, axis, vertex, vertex, vertex + stride), state, base, ahead);
    }
    if (axis === 0 ? i > 0 : vertex >= nx) {
      this.reach(state - 2 * stride, here + this.stepCost(trip, axis, vertex - stride, vertex - stride, vertex), state, base, ahead);
    }
  }

  private reach(state: number, cost: number, from: number, base: number, ahead: (state: number) => number): void {
    const seen = this.seen[state]!;
    if (seen === base + 1 || (seen === base && this.spent[state]! <= cost)) return;
    this.seen[state] = base;
    this.spent[state] = cost;
    this.from[state] = from;
    this.heap.push(cost + ahead(state), state);
  }

  /** The least a state can still cost: the way to the box as the crow walks, and the turns that take it in. */
  private estimator(trip: Trip): (state: number) => number {
    const { nx, xs, ys } = this.grid;
    const { x, y, width, height } = trip.target;
    const right = x + width;
    const bottom = y + height;
    const arriving = trip.targetSides.length === 1 ? axisOf(trip.targetSides[0]!) : undefined;
    return (state) => {
      const vertex = state >> 1;
      const i = vertex % nx;
      const px = xs[i]!;
      const py = ys[(vertex - i) / nx]!;
      const dx = px < x ? x - px : px > right ? px - right : 0;
      const dy = py < y ? y - py : py > bottom ? py - bottom : 0;
      const axis = state & 1;
      let turns = 0;
      if (arriving !== undefined) turns = axis !== arriving ? 1 : (arriving === 0 ? dy : dx) > 0 ? 2 : 0;
      else if (dx > 0 && dy > 0) turns = 1;
      else if (axis === 0 ? dy > 0 : dx > 0) turns = 1;
      return (this.mood === 'hasty' ? HASTE : 1) * (dx + dy + turns * COST.bend);
    };
  }

  private wayBack(last: number, starts: readonly Port[], endSide: AttachSide, cost: number): Way {
    const vertices: number[] = [];
    let state = last;
    for (;;) {
      const vertex = state >> 1;
      if (vertices[vertices.length - 1] !== vertex) vertices.push(vertex);
      const from = this.from[state]!;
      if (from < 0) return { vertices: Int32Array.from(vertices.reverse()), startSide: starts[-1 - from]!.side, endSide, cost };
      state = from;
    }
  }

  /** The runs of a way: which track each is on, by axis. */
  runs(way: Way): { axes: Axis[]; track: number[] } {
    const { nx, xs, ys } = this.grid;
    const axes: Axis[] = [axisOf(way.startSide)];
    const trackAt = (axis: Axis, vertex: number) => (axis === 0 ? ys[Math.floor(vertex / nx)]! : xs[vertex % nx]!);
    const track = [trackAt(axes[0]!, way.vertices[0]!)];
    const turnTo = (axis: Axis, vertex: number) => {
      if (axes[axes.length - 1] === axis) return;
      axes.push(axis);
      track.push(trackAt(axis, vertex));
    };
    for (let k = 0; k + 1 < way.vertices.length; k++) {
      const a = way.vertices[k]!;
      const b = way.vertices[k + 1]!;
      turnTo(Math.abs(a - b) === nx && nx > 1 ? 1 : 0, a);
    }
    turnTo(axisOf(way.endSide), way.vertices[way.vertices.length - 1]!);
    return { axes, track };
  }

  coverOf(rect: Rect): Cover {
    return coverOf(this.grid, rect);
  }
}

/** How many ends a side of a box has already. */
export type SideCrowd = (rect: Rect, side: AttachSide) => number;

/** The side a line leaves a box by that sets off from `at` toward `next`. */
function sideToward(at: Point, next: Point): AttachSide {
  if (Math.abs(next.x - at.x) >= Math.abs(next.y - at.y)) return next.x >= at.x ? 'right' : 'left';
  return next.y >= at.y ? 'bottom' : 'top';
}

function nearest(values: Float64Array, value: number): number {
  const after = Math.min(values.length - 1, above(values, value));
  return after > 0 && value - values[after - 1]! < values[after]! - value ? after - 1 : after;
}
