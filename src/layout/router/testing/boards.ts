// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import type { AttachSide, Point, Rect } from '../../../model/types';
import { drawnLine } from '../paths';
import type { RouterConnection, RouterGroup, RouterInput, RouterNode } from '../types';

/**
 * Boards for the router's tests: generated from a seed, so a failure names the board
 * it happened on, and the measures a route is judged by. Test support; not shipped.
 */

/** A small seeded generator (xorshift32): the same numbers everywhere. */
export function random(seed: number): () => number {
  let state = seed * 2654435761 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

const SIDES: readonly AttachSide[] = ['top', 'right', 'bottom', 'left'];
const pad = (at: number) => String(at).padStart(4, '0');

export const box = (id: string, x: number, y: number, width = 160, height = 80, group?: string): RouterNode =>
  ({ id, rect: { x, y, width, height }, ...(group ? { group } : {}) });

export const line = (id: string, sourceId: string, targetId: string, sides: Partial<RouterConnection> = {}): RouterConnection =>
  ({ id, sourceId, targetId, ...sides });

export interface Scatter {
  seed: number;
  boxes: number;
  lines: number;
  /** Least room between two boxes; 0 or less lets them touch and lie over one another. */
  gap?: number;
  /** Share of ends told which side to take. */
  sided?: number;
  /** Px of board per box, along each axis. */
  spread?: number;
}

/** Boxes strewn about, and lines mostly between near ones. */
export function scatter({ seed, boxes, lines, gap = 48, sided = 0, spread = 290 }: Scatter): RouterInput {
  const next = random(seed);
  const side = Math.ceil(Math.sqrt(boxes)) * spread;
  const nodes: RouterNode[] = [];
  for (let tries = 0; nodes.length < boxes && tries < boxes * 400; tries++) {
    const rect = {
      x: Math.round(next() * side * 1.3), y: Math.round(next() * side * 0.8),
      width: 160 + Math.round(next() * 3) * 20, height: 60 + Math.round(next() * 3) * 16,
    };
    if (gap > 0 && nodes.some((n) => near(n.rect, rect, gap))) continue;
    nodes.push({ id: `n${pad(nodes.length)}`, rect });
  }
  const connections: RouterConnection[] = [];
  const end = () => (next() < sided ? SIDES[Math.floor(next() * 4)] : undefined);
  while (connections.length < lines) {
    const from = nodes[Math.floor(next() * nodes.length)]!;
    const others = nodes.filter((n) => n !== from).sort((a, b) => apart(a.rect, from.rect) - apart(b.rect, from.rect) || (a.id < b.id ? -1 : 1));
    const to = others[Math.floor(next() * next() * Math.min(others.length, 30))]!;
    const [sourceSide, targetSide] = [end(), end()];
    connections.push(line(`c${pad(connections.length)}`, from.id, to.id, {
      ...(sourceSide ? { sourceSide } : {}), ...(targetSide ? { targetSide } : {}),
    }));
  }
  return { nodes, groups: [], connections };
}

/** Clusters of boxes in groups, side by side, with lines inside them and between. */
export function clustered(seed: number, clusters = 4, lines = 40): RouterInput {
  const next = random(seed);
  const nodes: RouterNode[] = [];
  const groups: RouterGroup[] = [];
  for (let c = 0; c < clusters; c++) {
    const [left, top] = [(c % 2) * 760, Math.floor(c / 2) * 460];
    groups.push({ id: `g${c}`, x: left, y: top, width: 600, height: 340 });
    for (let k = 0; k < 6; k++) nodes.push(box(`n${c}${k}`, left + 30 + (k % 3) * 200, top + 40 + Math.floor(k / 3) * 150, 140, 80, `g${c}`));
  }
  const connections: RouterConnection[] = [];
  while (connections.length < lines) {
    const from = nodes[Math.floor(next() * nodes.length)]!;
    const to = nodes[Math.floor(next() * nodes.length)]!;
    if (from !== to) connections.push(line(`c${pad(connections.length)}`, from.id, to.id));
  }
  return { nodes, groups, connections };
}

const near = (a: Rect, b: Rect, gap: number): boolean =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
const apart = (a: Rect, b: Rect): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** The same board with every list in another order. */
export function shuffled(input: RouterInput, seed: number): RouterInput {
  const next = random(seed);
  const mix = <T>(list: readonly T[]): T[] => list.map((one) => ({ one, at: next() })).sort((a, b) => a.at - b.at).map(({ one }) => one);
  return { nodes: mix(input.nodes), groups: mix(input.groups), connections: mix(input.connections) };
}

/** Every routed line as it is drawn, in order of id, without a point that lies on a straight run. */
export function drawn(input: RouterInput, routes: ReadonlyMap<string, readonly Point[]>): { line: RouterConnection; points: Point[] }[] {
  const rects = new Map(input.nodes.map((n) => [n.id, n.rect]));
  return [...input.connections].sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((one) => {
    const waypoints = routes.get(one.id);
    if (!waypoints) return [];
    return [{ line: one, points: cornersOf(drawnLine(waypoints, rects.get(one.sourceId)!, rects.get(one.targetId)!, one)) }];
  });
}

const EVEN = 0.02;

function cornersOf(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    const before = out[out.length - 2];
    if (last && Math.abs(last.x - point.x) < EVEN && Math.abs(last.y - point.y) < EVEN) continue;
    const straight = last && before && ((Math.abs(before.x - last.x) < EVEN && Math.abs(last.x - point.x) < EVEN)
      || (Math.abs(before.y - last.y) < EVEN && Math.abs(last.y - point.y) < EVEN));
    if (straight) out[out.length - 1] = point;
    else out.push(point);
  }
  return out;
}

/** How near two lines run side by side: the least distance between two parallel runs that share a stretch. */
export function closestLanes(lines: readonly { points: readonly Point[] }[]): number {
  const runs = lines.flatMap(({ points }, index) => points.slice(1).map((to, k) => {
    const from = points[k]!;
    const level = Math.abs(from.y - to.y) < EVEN;
    const [low, high] = level ? [from.x, to.x] : [from.y, to.y];
    return { index, level, at: level ? from.y : from.x, low: Math.min(low, high), high: Math.max(low, high) };
  }));
  let least = Infinity;
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const [a, b] = [runs[i]!, runs[j]!];
      if (a.index === b.index || a.level !== b.level || Math.min(a.high, b.high) - Math.max(a.low, b.low) < 1) continue;
      least = Math.min(least, Math.abs(a.at - b.at));
    }
  }
  return least;
}

/** How many times two lines cross, one level and one upright, away from the ends of both. */
export function crossings(lines: readonly { points: readonly Point[] }[]): number {
  const runs = lines.flatMap(({ points }, index) => points.slice(1).map((to, k) => ({ index, from: points[k]!, to })));
  const level = runs.filter(({ from, to }) => Math.abs(from.y - to.y) < EVEN);
  const upright = runs.filter(({ from, to }) => Math.abs(from.y - to.y) >= EVEN);
  const inside = (value: number, a: number, b: number) => value > Math.min(a, b) + 0.5 && value < Math.max(a, b) - 0.5;
  let count = 0;
  for (const a of level) {
    for (const b of upright) {
      if (a.index !== b.index && inside(b.from.x, a.from.x, a.to.x) && inside(a.from.y, b.from.y, b.to.y)) count++;
    }
  }
  return count;
}
