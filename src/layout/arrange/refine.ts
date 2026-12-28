// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Boxes traded between places until no trade makes the lines better.
 *
 * The places stand on rows and columns, and a box is only ever on one of them,
 * so whatever this decides reads as laid out by hand. It works on centres and
 * on straight lines between them: a stand-in for the routes, near enough to
 * tell which of two places is the better, and cheap enough to ask thousands
 * of times.
 */
import type { Edge } from './graph';

/** Places that trade among themselves: a cluster's, or a row's. `held` says which node is on each, or -1. */
export interface Pool { x: number[]; y: number[]; held: number[] }

/** A link that ends outside: how far it is to that side is all it costs. */
export interface Pull { node: number; axis: 'x' | 'y'; at: number; weight: number }

export interface Field {
  /** Centres, by node; written as boxes trade places. */
  x: Float64Array;
  y: Float64Array;
  width: ArrayLike<number>;
  height: ArrayLike<number>;
  edges: readonly Edge[];
  pulls: readonly Pull[];
  /** The way each edge should run. */
  flowOf(edge: number): 'x' | 'y';
  /** How much that counts: more where a person asked for it. */
  insist: number;
  /** One step from box to box on each axis: what a length is measured in. */
  stepX: number;
  stepY: number;
}

/** What one thing on a drawing costs beside a link one step long. */
export const COST = {
  /** A line that has to turn. */
  bend: 0.45,
  /** Two lines that cross. */
  crossing: 0.9,
  /** A line whose straight way is through a box it does not touch. */
  through: 1.1,
  /** A line against the flow, and one that neither follows it nor goes against it. */
  backward: 1.8,
  level: 0.9,
  /** The least of it: a line that stands across the flow and goes up, or to the left, where it could as well go on. */
  returning: 0.2,
} as const;

/** How hard one call looks: rounds over all the boxes, and places tried for each in one. */
export interface Search { rounds: number; places: number }
/** For a candidate among many, and for the few that are worked out in full. */
export const GLANCE: Search = { rounds: 1, places: 8 };
export const THOROUGH: Search = { rounds: 7, places: 14 };

/** Boards past this many links are judged on length and flow alone while boxes trade. */
const FULL_COST_LINKS = 900;
/** A box counts as run through when a line comes this far inside its edge. */
const INSIDE = 6;

/**
 * How much looking one call may do, in links and boxes compared. A count and
 * not a clock: the same board has to come out the same on a slow machine.
 */
export interface Effort { left: number }

export function refine(field: Field, pools: readonly Pool[], effort: Effort, search: Search): void {
  const judge = new Judge(field, effort);
  for (let round = 0; round < search.rounds; round += 1) {
    let better = false;
    for (const pool of pools) {
      for (let place = 0; place < pool.held.length; place += 1) {
        const node = pool.held[place];
        if (node < 0 || !judge.hasLinks(node)) continue;
        if (effort.left <= 0) return;
        if (tradeFrom(pool, place, judge, search.places)) better = true;
      }
    }
    if (!better) return;
  }
}

/** What a whole field costs as it stands: every link's own, and what they cross and run through. */
export function priceOf(field: Field): number {
  return new Judge(field, { left: 0 }).whole();
}

/** The best trade for the box on this place, made if it makes anything better. */
function tradeFrom(pool: Pool, place: number, judge: Judge, places: number): boolean {
  const node = pool.held[place];
  let best = -1;
  let gain = -1e-6;
  for (const other of nearest(pool, place, judge.wantedBy(node), places)) {
    const change = judge.change(node, pool.held[other], pool.x[other], pool.y[other], gain);
    if (change < gain) {
      gain = change;
      best = other;
    }
  }
  if (best < 0) return false;
  const swapped = pool.held[best];
  judge.put(node, pool.x[best], pool.y[best]);
  if (swapped >= 0) judge.put(swapped, pool.x[place], pool.y[place]);
  judge.settled();
  pool.held[best] = node;
  pool.held[place] = swapped;
  return true;
}

/** The places worth trying: nearest to where the box wants to be, and its neighbours, or a box between two equally good places never moves over. */
function nearest(pool: Pool, place: number, wanted: { x: number; y: number }, most: number): number[] {
  const found: number[] = [];
  const far: number[] = [];
  for (let index = 0; index < pool.held.length; index += 1) {
    if (index === place) continue;
    const away = Math.min(
      Math.abs(pool.x[index] - wanted.x) + Math.abs(pool.y[index] - wanted.y),
      1.5 * (Math.abs(pool.x[index] - pool.x[place]) + Math.abs(pool.y[index] - pool.y[place])),
    );
    if (found.length === most && away >= far[most - 1]) continue;
    let at = Math.min(found.length, most - 1);
    for (; at > 0 && far[at - 1] > away; at -= 1) {
      found[at] = found[at - 1];
      far[at] = far[at - 1];
    }
    found[at] = index;
    far[at] = away;
  }
  return found;
}

class Judge {
  private readonly field: Field;
  private readonly effort: Effort;
  private readonly from: Int32Array;
  private readonly to: Int32Array;
  private readonly halfW: Float64Array;
  private readonly halfH: Float64Array;
  private readonly flowsAcross: Uint8Array;
  private readonly touching: number[][];
  private readonly pulls: Pull[][];
  private readonly full: boolean;
  /** What each box's links cross and run through as things stand, worked out when asked and good until a trade. */
  private readonly standing: Float64Array;
  private readonly worked: Int32Array;
  private turn = 1;

  constructor(field: Field, effort: Effort) {
    this.field = field;
    this.effort = effort;
    const count = field.x.length;
    this.from = Int32Array.from(field.edges, (edge) => edge.a);
    this.to = Int32Array.from(field.edges, (edge) => edge.b);
    this.halfW = Float64Array.from({ length: count }, (_, box) => field.width[box] / 2 - INSIDE);
    this.halfH = Float64Array.from({ length: count }, (_, box) => field.height[box] / 2 - INSIDE);
    this.flowsAcross = Uint8Array.from(field.edges, (_, index) => (field.flowOf(index) === 'x' ? 1 : 0));
    this.touching = Array.from({ length: count }, () => []);
    this.pulls = Array.from({ length: count }, () => []);
    field.edges.forEach(({ a, b }, index) => {
      this.touching[a].push(index);
      this.touching[b].push(index);
    });
    for (const pull of field.pulls) this.pulls[pull.node].push(pull);
    this.full = field.edges.length <= FULL_COST_LINKS;
    this.standing = new Float64Array(count);
    this.worked = new Int32Array(count);
  }

  hasLinks(node: number): boolean {
    return this.touching[node].length > 0 || this.pulls[node].length > 0;
  }

  put(node: number, x: number, y: number): void {
    this.field.x[node] = x;
    this.field.y[node] = y;
  }

  /** A trade was made: nothing worked out before it holds. */
  settled(): void {
    this.turn += 1;
  }

  /** The middle of everything this box talks to. */
  wantedBy(node: number): { x: number; y: number } {
    const { x, y, edges } = this.field;
    let [sumX, sumY, weight] = [0, 0, 0];
    for (const index of this.touching[node]) {
      const other = this.from[index] === node ? this.to[index] : this.from[index];
      sumX += x[other] * edges[index].weight;
      sumY += y[other] * edges[index].weight;
      weight += edges[index].weight;
    }
    return weight > 0 ? { x: sumX / weight, y: sumY / weight } : { x: x[node], y: y[node] };
  }

  /** What a trade changes: below zero, it is for the better. `bar` is the best so far; past it nothing more is worked out. */
  change(node: number, other: number, toX: number, toY: number, bar: number): number {
    const { x, y } = this.field;
    const fromX = x[node];
    const fromY = y[node];
    let change = -this.near(node, -1);
    if (other >= 0) change -= this.near(other, node);
    // All these two have to win back is what meets them now; from there on it only adds up.
    if (this.full) change -= this.metNow(node) + (other >= 0 ? this.metNow(other) : 0);
    this.put(node, toX, toY);
    if (other >= 0) this.put(other, fromX, fromY);
    change += this.near(node, -1);
    if (other >= 0) change += this.near(other, node);
    this.effort.left -= 8;
    if (this.full) {
      change = this.metUpTo(node, change, bar);
      if (other >= 0) change = this.metUpTo(other, change, bar);
    }
    this.put(node, fromX, fromY);
    if (other >= 0) this.put(other, toX, toY);
    return change;
  }

  whole(): number {
    const { edges, x } = this.field;
    let cost = 0;
    for (let index = 0; index < edges.length; index += 1) cost += this.own(index);
    for (let node = 0; node < x.length; node += 1) cost += this.pulled(node);
    if (!this.full) return cost;
    // A crossing is met from both of its lines, a box run through from the one.
    for (let index = 0; index < edges.length; index += 1) cost += this.crossed(index) / 2 + this.through(index);
    return cost;
  }

  /** The links of one box and its pulls, on their own; without the link to `but`, which the other end counts. */
  private near(node: number, but: number): number {
    let cost = this.pulled(node);
    for (const index of this.touching[node]) {
      if (but < 0 || (this.from[index] !== but && this.to[index] !== but)) cost += this.own(index);
    }
    return cost;
  }

  private pulled(node: number): number {
    let cost = 0;
    for (const { axis, at, weight } of this.pulls[node]) {
      cost += weight * (axis === 'x' ? Math.abs(this.field.x[node] - at) / this.field.stepX : Math.abs(this.field.y[node] - at) / this.field.stepY);
    }
    return cost;
  }

  /** Length, a turn and the flow of one link. */
  private own(index: number): number {
    const { x, y, edges, stepX, stepY } = this.field;
    const { a, b, weight, flow } = edges[index];
    const across = (x[b] - x[a]) / stepX;
    const down = (y[b] - y[a]) / stepY;
    const turns = Math.abs(across) > 0.12 && Math.abs(down) > 0.12;
    const against = this.flowsAcross[index] === 1 ? againstFlow(across, down, flow) : againstFlow(down, across, flow);
    return weight * (Math.abs(across) + Math.abs(down)) + Math.sqrt(weight) * ((turns ? COST.bend : 0) + against * this.field.insist);
  }

  private metNow(node: number): number {
    if (this.worked[node] !== this.turn) {
      this.worked[node] = this.turn;
      this.standing[node] = this.metUpTo(node, 0, Infinity);
    }
    return this.standing[node];
  }

  /** `cost` with what this box's links cross and run through, and what runs through it; given up on at `bar`. */
  private metUpTo(node: number, cost: number, bar: number): number {
    let sum = cost;
    if (sum < bar) sum += this.over(node);
    for (const index of this.touching[node]) {
      if (sum < bar) sum += this.crossed(index);
      if (sum < bar) sum += this.through(index);
    }
    return sum;
  }

  private crossed(index: number): number {
    const { from, to } = this;
    const { x, y } = this.field;
    const a = from[index];
    const b = to[index];
    const ax = x[a];
    const ay = y[a];
    const bx = x[b];
    const by = y[b];
    const left = Math.min(ax, bx);
    const right = Math.max(ax, bx);
    const top = Math.min(ay, by);
    const bottom = Math.max(ay, by);
    let count = 0;
    for (let at = 0; at < from.length; at += 1) {
      const c = from[at];
      const d = to[at];
      const cx = x[c];
      const dx = x[d];
      if ((cx < left && dx < left) || (cx > right && dx > right)) continue;
      const cy = y[c];
      const dy = y[d];
      if ((cy < top && dy < top) || (cy > bottom && dy > bottom)) continue;
      if (c === a || c === b || d === a || d === b) continue;
      if (cross(ax, ay, bx, by, cx, cy, dx, dy)) count += 1;
    }
    this.effort.left -= from.length;
    return count * COST.crossing;
  }

  private through(index: number): number {
    const { x, y } = this.field;
    const { halfW, halfH } = this;
    const a = this.from[index];
    const b = this.to[index];
    const ax = x[a];
    const ay = y[a];
    const bx = x[b];
    const by = y[b];
    const left = Math.min(ax, bx);
    const right = Math.max(ax, bx);
    const top = Math.min(ay, by);
    const bottom = Math.max(ay, by);
    let count = 0;
    for (let box = 0; box < x.length; box += 1) {
      const cx = x[box];
      const cy = y[box];
      if (cx + halfW[box] < left || cx - halfW[box] > right || cy + halfH[box] < top || cy - halfH[box] > bottom) continue;
      if (box !== a && box !== b && meets(ax, ay, bx, by, cx, cy, halfW[box], halfH[box])) count += 1;
    }
    this.effort.left -= x.length;
    return count * COST.through;
  }

  /** Which of the other links run through this box. */
  private over(box: number): number {
    const { from, to } = this;
    const { x, y } = this.field;
    const halfW = this.halfW[box];
    const halfH = this.halfH[box];
    const cx = x[box];
    const cy = y[box];
    let count = 0;
    for (let at = 0; at < from.length; at += 1) {
      const a = from[at];
      const b = to[at];
      const ax = x[a];
      const bx = x[b];
      if ((ax < cx - halfW && bx < cx - halfW) || (ax > cx + halfW && bx > cx + halfW)) continue;
      const ay = y[a];
      const by = y[b];
      if ((ay < cy - halfH && by < cy - halfH) || (ay > cy + halfH && by > cy + halfH)) continue;
      if (a !== box && b !== box && meets(ax, ay, bx, by, cx, cy, halfW, halfH)) count += 1;
    }
    this.effort.left -= from.length;
    return count * COST.through;
  }
}

/** What a link costs that runs this many steps along the flow and this many across it. */
export function againstFlow(along: number, across: number, flow: number): number {
  if (flow === 0) return 0;
  const ahead = along * Math.sign(flow);
  if (ahead >= 0.12) return 0;
  return ahead < -0.12 ? COST.backward : COST.level + (across * Math.sign(flow) < 0 ? COST.returning : 0);
}

/** Whether two lines cross between their ends, their bounds known to meet. */
function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const one = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const two = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  if (one * two >= 0) return false;
  const three = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const four = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return three * four < 0;
}

/** Whether a straight line meets the box round (cx, cy) of these half sizes, their bounds known to meet: the separating axis left is the line's own. */
function meets(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, halfW: number, halfH: number): boolean {
  const reach = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  return reach <= Math.abs(bx - ax) * halfH + Math.abs(by - ay) * halfW;
}
