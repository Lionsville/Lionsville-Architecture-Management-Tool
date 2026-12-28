// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The lines as they will about run, before anybody routes them.
 *
 * Each link takes the best of a handful of shapes a router would pick from —
 * straight, one turn over a gap, or round what is in the way — along the middle
 * of the gaps between the boxes. It is not a route and never drawn. It says how
 * many lines share a gap, which is how wide the gap has to be, and what one
 * candidate's lines cost beside another's.
 */
import type { Laid, Sizes, Strip } from './grid';

/** What a lane takes, and what is kept clear between a lane and a box: the router's own measures. */
export const LANE = 14;
export const LANE_CLEAR = 12;
/** More lanes than this in one gap and lines share them. */
const MOST_LANES = 9;
/** How many ways round are tried for one link. */
const CORRIDORS = 5;

/** A straight piece of a line: `h` runs along x at `at`, from `from` to `to`. */
export interface Run { along: 'h' | 'v'; at: number; from: number; to: number; link: number }

/** `length` in steps, a step along x as good as one along y. */
export interface Runs { runs: Run[]; length: number; bends: number }

export function runsOf(laid: Laid, sizes: Sizes, links: readonly { a: number; b: number }[], step: { x: number; y: number }): Runs {
  const found: Runs = { runs: [], length: 0, bends: 0 };
  const boxes = Array.from(laid.x, (x, node) => ({ x, y: laid.y[node], right: x + sizes.width[node], bottom: laid.y[node] + sizes.height[node] }));
  const between = { h: byPlace(laid.strips, 'h'), v: byPlace(laid.strips, 'v') };
  const standing = { h: ranked(boxes, 'h'), v: ranked(boxes, 'v') };
  links.forEach(({ a, b }, link) => {
    const path = bestPath(boxes, standing, between, a, b);
    for (const run of path) {
      found.runs.push({ ...run, link });
      found.length += Math.abs(run.to - run.from) / (run.along === 'h' ? step.x : step.y);
    }
    found.bends += path.length - 1;
  });
  return found;
}

type Box = { x: number; y: number; right: number; bottom: number };
type Piece = Omit<Run, 'link'>;
type Between = Record<'h' | 'v', Strip[]>;

function byPlace(strips: readonly Strip[], along: 'h' | 'v'): Strip[] {
  return strips.filter((strip) => strip.along === along).sort((p, q) => p.from - q.from || p.start - q.start);
}

const middle = (strip: Strip) => (strip.from + strip.to) / 2;

function bestPath(boxes: readonly Box[], standing: Record<'h' | 'v', Ranked>, between: Between, a: number, b: number): Piece[] {
  const [from, to] = [boxes[a], boxes[b]];
  const start = { x: (from.x + from.right) / 2, y: (from.y + from.bottom) / 2 };
  const end = { x: (to.x + to.right) / 2, y: (to.y + to.bottom) / 2 };
  let best: Piece[] = [];
  let least = Infinity;
  const offer = (runs: Piece[]) => {
    const length = runs.reduce((sum, run) => sum + Math.abs(run.to - run.from), 0);
    const cost = length + runs.length * 40;
    if (cost >= least) return;
    const total = cost + 700 * runs.reduce((sum, run) => sum + hits(run, standing[run.along], from, to, least - cost), 0);
    if (total < least) {
      least = total;
      best = runs;
    }
  };
  const h = (at: number, x1: number, x2: number): Piece => ({ along: 'h', at, from: x1, to: x2 });
  const v = (at: number, y1: number, y2: number): Piece => ({ along: 'v', at, from: y1, to: y2 });
  const shared = (low: number, high: number) => (high - low > 16 ? (low + high) / 2 : undefined);
  const straightX = shared(Math.max(from.x, to.x), Math.min(from.right, to.right));
  const straightY = shared(Math.max(from.y, to.y), Math.min(from.bottom, to.bottom));
  if (straightX !== undefined) offer([v(straightX, start.y, end.y)]);
  if (straightY !== undefined) offer([h(straightY, start.x, end.x)]);
  offer([h(start.y, start.x, end.x), v(end.x, start.y, end.y)]);
  offer([v(start.x, start.y, end.y), h(end.y, start.x, end.x)]);
  const rows = around(between.h, start.y, end.y, Math.min(start.x, end.x), Math.max(start.x, end.x));
  const cols = around(between.v, start.x, end.x, Math.min(start.y, end.y), Math.max(start.y, end.y));
  for (const strip of rows) offer([v(start.x, start.y, middle(strip)), h(middle(strip), start.x, end.x), v(end.x, middle(strip), end.y)]);
  for (const strip of cols) offer([h(start.y, start.x, middle(strip)), v(middle(strip), start.y, end.y), h(end.y, middle(strip), end.x)]);
  if (least < 700 || rows.length < 2) return best;
  // Everything simple runs through a box: out into a gap, along a corridor, and back in from another gap.
  const [first, last] = [rows[0], rows[rows.length - 1]].map(middle);
  for (const strip of cols) {
    offer([v(start.x, start.y, first), h(first, start.x, middle(strip)), v(middle(strip), first, last), h(last, middle(strip), end.x), v(end.x, last, end.y)]);
  }
  return best;
}

/** The gaps between two places, or the nearest beside them where there is none, that reach the stretch asked for. */
function around(strips: readonly Strip[], p: number, q: number, start: number, end: number): Strip[] {
  const [low, high] = p < q ? [p, q] : [q, p];
  const reaching = strips.filter((strip) => strip.start <= end && strip.end >= start);
  const inside = reaching.filter((strip) => middle(strip) > low && middle(strip) < high);
  const ordered = p < q ? inside : [...inside].reverse();
  if (ordered.length > CORRIDORS) return [...ordered.slice(0, 2), ...ordered.slice(-(CORRIDORS - 2))];
  if (ordered.length > 1) return ordered;
  const before = reaching.filter((strip) => middle(strip) <= low).slice(-1);
  const after = reaching.filter((strip) => middle(strip) >= high).slice(0, 1);
  return [...ordered, ...before, ...after];
}

/** The boxes in the order a piece running this way meets them from the side, and the most one reaches across it. */
interface Ranked { boxes: Box[]; reach: number }

function ranked(boxes: readonly Box[], along: 'h' | 'v'): Ranked {
  return along === 'h'
    ? { boxes: [...boxes].sort((p, q) => p.y - q.y), reach: Math.max(0, ...boxes.map((box) => box.bottom - box.y)) }
    : { boxes: [...boxes].sort((p, q) => p.x - q.x), reach: Math.max(0, ...boxes.map((box) => box.right - box.x)) };
}

/** How many boxes a piece runs through but the two it joins, given up on once it can no longer win. */
function hits(run: Piece, { boxes, reach }: Ranked, from: Box, to: Box, worth: number): number {
  const low = Math.min(run.from, run.to);
  const high = Math.max(run.from, run.to);
  const flat = run.along === 'h';
  let count = 0;
  for (let index = firstPast(boxes, run.at - reach, (box) => (flat ? box.y : box.x)); index < boxes.length; index += 1) {
    const box = boxes[index];
    if ((flat ? box.y : box.x) >= run.at) break;
    const met = flat ? run.at < box.bottom && low < box.right && high > box.x : run.at < box.right && low < box.bottom && high > box.y;
    if (!met || box === from || box === to) continue;
    count += 1;
    if (count * 700 >= worth) break;
  }
  return count;
}

/**
 * Every gap opened for the lines that share it: the most that lie side by side
 * at any point along it, a lane each and room to the boxes either side. Never
 * less than it was. Written into the grids.
 */
export function openGaps(laid: Laid, runs: readonly Run[]): void {
  for (const strip of laid.strips) {
    const lanes = mostAtOnce(runs.filter((run) => run.along === strip.along && run.at >= strip.from && run.at <= strip.to), strip);
    const gaps = strip.along === 'h' ? strip.grid.rowGaps : strip.grid.colGaps;
    // One line has the gap to itself, whatever is left beside it: two pixels more there would set its column off from the rest.
    const room = lanes < 2 ? 0 : Math.min(lanes, MOST_LANES) * LANE + 2 * LANE_CLEAR;
    gaps[strip.index] = Math.max(gaps[strip.index], room);
  }
}

function mostAtOnce(runs: readonly Run[], strip: Strip): number {
  const ends: { at: number; step: number }[] = [];
  for (const { from, to } of runs) {
    const [low, high] = [Math.max(Math.min(from, to), strip.start), Math.min(Math.max(from, to), strip.end)];
    if (high - low < 1) continue;
    ends.push({ at: low, step: 1 }, { at: high, step: -1 });
  }
  ends.sort((p, q) => p.at - q.at || p.step - q.step);
  let [open, most] = [0, 0];
  for (const { step } of ends) {
    open += step;
    most = Math.max(most, open);
  }
  return most;
}

/** How often two lines cross; two that share an end are let off. */
export function crossingsOf(runs: readonly Run[], links: readonly { a: number; b: number }[]): number {
  const across = runs.filter((run) => run.along === 'h');
  const down = runs.filter((run) => run.along === 'v').sort((p, q) => p.at - q.at);
  let count = 0;
  for (const one of across) {
    const [low, high] = [Math.min(one.from, one.to), Math.max(one.from, one.to)];
    for (let index = firstPast(down, low, (run) => run.at); index < down.length && down[index].at < high; index += 1) {
      const two = down[index];
      if (two.link === one.link || Math.min(two.from, two.to) >= one.at || Math.max(two.from, two.to) <= one.at) continue;
      const [p, q] = [links[one.link], links[two.link]];
      if (p.a !== q.a && p.a !== q.b && p.b !== q.a && p.b !== q.b) count += 1;
    }
  }
  return count;
}

function firstPast<T>(sorted: readonly T[], at: number, of: (one: T) => number): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (of(sorted[mid]) <= at) low = mid + 1;
    else high = mid;
  }
  return low;
}
