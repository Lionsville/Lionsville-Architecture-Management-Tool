// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { AttachSide, Point, Rect } from '../../model/types';
import { above, buildGrid, lastBelow, type Grid } from './grid';
import { assignLanes } from './lanes';
import { drawnLine, fixedPaths, pointsOf, sideAt, type Path } from './paths';
import { WayFinder, type Trip, type Way } from './ways';
import { COST } from './tuning';
import type { RouteOptions, RouterConnection, RouterGroup, RouterInput, RouterNode, RouterResult } from './types';

/**
 * How many steps one pass may search before it stops improving, and how many of them a
 * line brings. Counted, not timed, so the answer is the same on every machine. A step
 * is about 0.15 microseconds on a fast laptop, so this is some four seconds there; a
 * board of a hundred lines uses a tenth of what it may.
 */
export const WORK_LIMIT = 25_000_000;
const WORK_PER_LINE = 25_000;

/** Boards run to a few thousand px; past this a coordinate is a mistake somewhere. */
const MAX_COORDINATE = 1e7;

const ALL_SIDES: readonly AttachSide[] = ['top', 'right', 'bottom', 'left'];

/** Locale-independent order: routes must not differ with the machine's language. */
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function isSafe(rect: Rect): boolean {
  const { x, y, width, height } = rect;
  return [x, y, width, height].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_COORDINATE) && width >= 0 && height >= 0;
}

const holds = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

const holdsMiddle = (outer: Rect, inner: Rect): boolean => {
  const x = inner.x + inner.width / 2;
  const y = inner.y + inner.height / 2;
  return x > outer.x && x < outer.x + outer.width && y > outer.y && y < outer.y + outer.height;
};

/**
 * Routes lines round boxes: level and upright runs only, as few bends and crossings
 * as there can be, and lines that share a channel side by side in it.
 *
 * Deterministic: everything is taken in order of id, so the order of the arrays does
 * not matter. Pure: no clock, no random number, nothing kept between calls.
 */
export function routeLines(input: RouterInput, options: RouteOptions = {}): RouterResult {
  const board = readBoard(input, options);
  const routes = new Map<string, Point[]>();
  if (board.lines.length > 0) {
    const paths = searchAll(board, options.workLimit ?? Math.min(WORK_LIMIT, 1_000_000 + WORK_PER_LINE * board.lines.length));
    assignLanes([...paths, ...board.kept], {
      nodes: board.nodes.map((n) => n.rect), groups: board.groups, rectOf: (id) => board.byId.get(id)?.rect,
    });
    const found = new Map(paths.map((path) => [path.id, path]));
    const alone = sidesUsedOnce([...paths, ...board.kept]);
    for (const line of board.lines) {
      const path = found.get(line.id);
      if (path) routes.set(line.id, waypointsOf(path, line, board, alone));
      else routes.set(line.id, []);
    }
  }
  return {
    routes,
    skipped: board.unsafe.length === 0 ? [] : [{ connectorCount: board.unsafe.length, connectionIds: board.unsafe }],
  };
}

const finite = (points: readonly Point[]): boolean => points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
const square = (points: readonly Point[]): boolean =>
  points.every((p, i) => i === 0 || Math.abs(p.x - points[i - 1]!.x) < 0.5 || Math.abs(p.y - points[i - 1]!.y) < 0.5);

interface Board {
  nodes: RouterNode[];
  byId: ReadonlyMap<string, RouterNode>;
  groups: RouterGroup[];
  lines: RouterConnection[];
  kept: Path[];
  keptLines: Point[][];
  /** The lines to route that had a way before, as they were drawn. */
  courses: Map<string, Point[]>;
  unsafe: string[];
}

function readBoard(input: RouterInput, { only, keep, before }: RouteOptions): Board {
  const nodes = input.nodes.filter((n) => isSafe(n.rect)).sort((a, b) => compareText(a.id, b.id));
  const groups = input.groups.filter(isSafe).sort((a, b) => compareText(a.id, b.id) || a.x - b.x || a.y - b.y);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const known = new Set(input.nodes.map((n) => n.id));
  const board: Board = { nodes, byId, groups, lines: [], kept: [], keptLines: [], courses: new Map(), unsafe: [] };
  for (const line of [...input.connections].sort((a, b) => compareText(a.id, b.id))) {
    if (line.sourceId === line.targetId || !known.has(line.sourceId) || !known.has(line.targetId)) continue;
    const source = byId.get(line.sourceId);
    const target = byId.get(line.targetId);
    const waypoints = keep?.get(line.id);
    if (waypoints) {
      if (!source || !target || !finite(waypoints)) continue;
      const drawn = drawnLine(waypoints, source.rect, target.rect, line);
      board.keptLines.push(drawn);
      board.kept.push(...fixedPaths(line.id, drawn));
    } else if (!only || only.has(line.id)) {
      if (!source || !target) { board.unsafe.push(line.id); continue; }
      board.lines.push(line);
      const course = before?.get(line.id);
      const drawn = course && finite(course) ? drawnLine(course, source.rect, target.rect, line) : undefined;
      // A box that moved out from under its line leaves it at an angle: that course is gone.
      if (drawn && square(drawn)) board.courses.set(line.id, drawn);
    }
  }
  return board;
}

/** A way for every line: the shortest first, and then each again with the others in place. */
function searchAll(board: Board, workLimit: number): Path[] {
  const grid = buildGrid(board.nodes, board.groups, board.kept);
  const search = new WayFinder(grid);
  for (const line of board.keptLines) obstruct(search, grid, line);
  const crowd = new Crowd();
  const trips = board.lines.flatMap((line) => tripOf(line, board, search) ?? []);
  const reach = (t: Trip) => Math.abs(t.source.x + t.source.width / 2 - t.target.x - t.target.width / 2)
    + Math.abs(t.source.y + t.source.height / 2 - t.target.y - t.target.height / 2);
  trips.sort((a, b) => reach(a) - reach(b) || compareText(a.id, b.id));
  const siblingsOf = siblingFinder(trips);
  const ways = new Map<string, Way>();
  const put = (trip: Trip, way: Way) => {
    search.mark(way, 1);
    crowd.add(trip, way, 1);
    ways.set(trip.id, way);
  };
  /** Takes a line off, looks for a better way with the others in place, and lays that or the one it had. */
  const lay = (trip: Trip, hasty: boolean): boolean => {
    const before = ways.get(trip.id);
    if (before) { search.mark(before, -1); crowd.add(trip, before, -1); }
    const siblings = siblingsOf(trip).flatMap((id) => ways.get(id) ?? []);
    const way = search.among(siblings, () => {
      const at = (rect: Rect, side: AttachSide) => crowd.at(rect, side);
      const found = search.find(trip, at, hasty);
      const stays = before && (!found || search.price(trip, before, at) - found.cost <= (board.courses.has(trip.id) ? COST.habit : 0.01));
      return stays ? before : found;
    });
    if (way) put(trip, way);
    return way !== before;
  };
  // A line that had a course takes it up again before anybody looks for a new one.
  for (const trip of trips) {
    const course = board.courses.get(trip.id);
    const way = course && search.follow(trip, course);
    if (way) put(trip, way);
  }
  for (const trip of trips) if (!ways.has(trip.id)) lay(trip, search.steps >= workLimit * 0.6);
  for (let round = 1; round < COST.rounds; round++) {
    let changed = false;
    for (const trip of trips) {
      if (search.steps >= workLimit) break;
      if (lay(trip, false)) changed = true;
    }
    if (!changed || search.steps >= workLimit) break;
  }
  return trips.flatMap((trip) => {
    const way = ways.get(trip.id);
    return way ? [pathOf(trip, way, search)] : [];
  });
}

/** How many ends each side of each box has. */
class Crowd {
  private readonly ends = new Map<Rect, Record<AttachSide, number>>();

  at(rect: Rect, side: AttachSide): number {
    return this.ends.get(rect)?.[side] ?? 0;
  }

  add(trip: Trip, way: Way, by: number): void {
    for (const [rect, side] of [[trip.source, way.startSide], [trip.target, way.endSide]] as const) {
      const held = this.ends.get(rect) ?? { top: 0, right: 0, bottom: 0, left: 0 };
      held[side] += by;
      this.ends.set(rect, held);
    }
  }
}

function siblingFinder(trips: readonly Trip[]): (trip: Trip) => string[] {
  const at = new Map<Rect, string[]>();
  for (const trip of trips) {
    for (const rect of [trip.source, trip.target]) {
      const list = at.get(rect);
      if (list) list.push(trip.id);
      else at.set(rect, [trip.id]);
    }
  }
  return (trip) => [...new Set([...at.get(trip.source)!, ...at.get(trip.target)!])].filter((id) => id !== trip.id);
}

/**
 * A line as the search takes it, or undefined where one box lies inside the other: no
 * way round exists between a box and what it holds, and the renderer's own short
 * straight line is what is wanted.
 */
function tripOf(line: RouterConnection, board: Board, search: WayFinder): Trip | undefined {
  const source = board.byId.get(line.sourceId)!;
  const target = board.byId.get(line.targetId)!;
  const free = !line.sourceSide && !line.targetSide;
  if (free && (holds(source.rect, target.rect) || holds(target.rect, source.rect))) return undefined;
  const ends = [source, target];
  return {
    id: line.id,
    sourceId: source.id,
    targetId: target.id,
    source: source.rect,
    target: target.rect,
    sourceSides: line.sourceSide ? [line.sourceSide] : ALL_SIDES,
    targetSides: line.targetSide ? [line.targetSide] : ALL_SIDES,
    openGroups: board.groups.filter((g) => ends.some((n) => n.group === g.id || holdsMiddle(g, n.rect))).map((g) => search.coverOf(g)),
    openBoxes: board.nodes.filter((n) => ends.some((end) => end !== n && holds(n.rect, end.rect))).map((n) => search.coverOf(n.rect)),
  };
}

function pathOf(trip: Trip, way: Way, search: WayFinder): Path {
  const { axes, track } = search.runs(way);
  return {
    id: trip.id, sourceId: trip.sourceId, targetId: trip.targetId, axes, track, at: [...track],
    start: sideAt(trip.source, way.startSide), end: sideAt(trip.target, way.endSide),
    startSide: way.startSide, endSide: way.endSide, fixed: false,
  };
}

/** Makes every step that crosses a kept line cost a crossing. */
function obstruct(search: WayFinder, grid: Grid, line: readonly Point[]): void {
  const { xs, ys, nx } = grid;
  for (let k = 0; k + 1 < line.length; k++) {
    const a = line[k]!;
    const b = line[k + 1]!;
    // The upright steps a leg crosses: in each column it passes, the one its height there falls in.
    if (Math.abs(a.x - b.x) > 0.5) {
      const last = lastBelow(xs, Math.max(a.x, b.x));
      for (let i = above(xs, Math.min(a.x, b.x)); i <= last; i++) {
        const j = lastBelow(ys, a.y + ((b.y - a.y) * (xs[i]! - a.x)) / (b.x - a.x));
        if (j >= 0 && j + 1 < ys.length) search.obstruct(1, j * nx + i, 1);
      }
    }
    if (Math.abs(a.y - b.y) > 0.5) {
      const last = lastBelow(ys, Math.max(a.y, b.y));
      for (let j = above(ys, Math.min(a.y, b.y)); j <= last; j++) {
        const i = lastBelow(xs, a.x + ((b.x - a.x) * (ys[j]! - a.y)) / (b.y - a.y));
        if (i >= 0 && i + 1 < xs.length) search.obstruct(0, j * nx + i, 1);
      }
    }
  }
}

/** Whether a side of a box has one line only. */
function sidesUsedOnce(paths: readonly Path[]): (id: string, side: AttachSide) => boolean {
  const used = new Map<string, number>();
  const key = (id: string, side: AttachSide) => `${side} ${id}`;
  for (const path of paths) {
    for (const one of [key(path.sourceId, path.startSide), key(path.targetId, path.endSide)]) used.set(one, (used.get(one) ?? 0) + 1);
  }
  return (id, side) => used.get(key(id, side)) === 1;
}

/** Two decimals: finer digits mean nothing on a board, and are stored and compared for ever. */
const rounded = (p: Point): Point => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });

/**
 * The waypoints to store: the bends, and the attachment of an end whose side is
 * fixed. A straight line has no bend to say where it runs, and with none the renderer
 * joins the middles of the two sides, so off the middle it carries one point halfway.
 */
function waypointsOf(path: Path, line: RouterConnection, board: Board, alone: (id: string, side: AttachSide) => boolean): Point[] {
  const points = pointsOf(path).map(rounded);
  const kept = points.slice(line.sourceSide ? 0 : 1, line.targetSide ? points.length : -1);
  if (kept.length > 0) return kept;
  const [from, to] = [points[0]!, points[1]!];
  const drawn = drawnLine([], board.byId.get(line.sourceId)!.rect, board.byId.get(line.targetId)!.rect, line).map(rounded);
  const asDrawn = drawn.length === 2 && samePoint(drawn[0]!, from) && samePoint(drawn[1]!, to);
  if (asDrawn && alone(line.sourceId, path.startSide) && alone(line.targetId, path.endSide)) return [];
  return [rounded({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })];
}

const samePoint = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05;
