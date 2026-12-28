// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import type { AttachSide, Point, Rect } from '../../model/types';
import { pathHitsObstacles } from '../geometry';
import { diagonalSegments, pathClearance } from '../routeTestSupport';
import { routeLines } from './routeLines';
import { box, closestLanes, clustered, crossings, drawn, line, scatter, shuffled } from './testing/boards';
import { LANE, MIN_CLEARANCE } from './tuning';
import type { RouterInput } from './types';

/**
 * What a route has to be, on boards generated from a seed: never a coordinate, always
 * a property of the line as the renderer draws it. A failure names its seed.
 */

const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);

const rectsOf = (input: RouterInput) => new Map(input.nodes.map((n) => [n.id, n.rect]));

/** The side of `rect` a line meets at `point` coming from `inner`, or undefined where it does not meet one square. */
function sideMet(rect: Rect, point: Point, inner: Point): AttachSide | undefined {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  const level = near(point.y, inner.y);
  const upright = near(point.x, inner.x);
  if (level && point.y > rect.y && point.y < rect.y + rect.height) {
    if (near(point.x, rect.x) && inner.x < point.x) return 'left';
    if (near(point.x, rect.x + rect.width) && inner.x > point.x) return 'right';
  }
  if (upright && point.x > rect.x && point.x < rect.x + rect.width) {
    if (near(point.y, rect.y) && inner.y < point.y) return 'top';
    if (near(point.y, rect.y + rect.height) && inner.y > point.y) return 'bottom';
  }
  return undefined;
}

function expectClean(input: RouterInput, name: string): void {
  const { routes, skipped } = routeLines(input);
  expect(skipped).toEqual([]);
  const rects = rectsOf(input);
  const boxes = [...rects.values()];
  const lines = drawn(input, routes);
  expect(lines).toHaveLength(input.connections.length);
  for (const { line: one, points } of lines) {
    const label = `${name} ${one.id} ${JSON.stringify(points)}`;
    expect(diagonalSegments(points), label).toEqual([]);
    expect(pathHitsObstacles(points, boxes), label).toBe(0);
    const [start, end] = [sideMet(rects.get(one.sourceId)!, points[0]!, points[1]!), sideMet(rects.get(one.targetId)!, points[points.length - 1]!, points[points.length - 2]!)];
    expect(start, label).toBeDefined();
    expect(end, label).toBeDefined();
    if (one.sourceSide) expect(start, label).toBe(one.sourceSide);
    if (one.targetSide) expect(end, label).toBe(one.targetSide);
  }
}

describe('routeLines — on any board', () => {
  it.each(SEEDS)('goes round every box and meets its own square (seed %i)', (seed) => {
    expectClean(scatter({ seed, boxes: 12 + seed, lines: 14 + 2 * seed }), `scatter ${seed}`);
  });

  it.each(SEEDS)('honours the sides it is given (seed %i)', (seed) => {
    expectClean(scatter({ seed: seed + 100, boxes: 14, lines: 24, sided: 0.6 }), `sided ${seed}`);
  });

  it.each(SEEDS)('and among groups (seed %i)', (seed) => {
    expectClean(clustered(seed), `clustered ${seed}`);
  });

  it.each(SEEDS)('keeps lines in lanes of their own (seed %i)', (seed) => {
    const input = scatter({ seed: seed + 200, boxes: 25, lines: 40 });
    expect(closestLanes(drawn(input, routeLines(input).routes))).toBeGreaterThan(5);
  });

  it.each(SEEDS)('is the same whatever order the lists are in (seed %i)', (seed) => {
    const input = seed % 2 ? scatter({ seed, boxes: 25, lines: 45, sided: 0.2 }) : clustered(seed);
    const sorted = ({ routes }: ReturnType<typeof routeLines>) => [...routes].sort(([a], [b]) => (a < b ? -1 : 1));
    const once = sorted(routeLines(input));
    expect(sorted(routeLines(shuffled(input, seed)))).toEqual(once);
    expect(sorted(routeLines(input))).toEqual(once);
  });

  it.each(SEEDS)('answers for boxes lying over and inside one another (seed %i)', (seed) => {
    const input = scatter({ seed: seed + 300, boxes: 24, lines: 40, gap: 0, spread: 130, sided: 0.3 });
    const { routes, skipped } = routeLines(input);
    expect(skipped).toEqual([]);
    expect(routes.size).toBe(input.connections.length);
    for (const points of routes.values()) for (const p of points) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    for (const { points, line: one } of drawn(input, routes)) {
      if (routes.get(one.id)!.length > 0) expect(diagonalSegments(points), `${seed} ${one.id}`).toEqual([]);
    }
  });
});

describe('routeLines — straight when it can be', () => {
  const route = (input: RouterInput) => drawn(input, routeLines(input).routes).map(({ points }) => points);

  it('joins two level boxes by nothing at all, which the renderer draws straight', () => {
    expect(routeLines({ nodes: [box('a', 0, 0), box('b', 400, 0)], groups: [], connections: [line('1', 'a', 'b')] }).routes.get('1')).toEqual([]);
  });

  it('runs straight through what two sides share, off the middle of both, and says where', () => {
    const input = { nodes: [box('a', 0, 0), box('b', 400, 50)], groups: [], connections: [line('1', 'a', 'b')] };
    const waypoints = routeLines(input).routes.get('1')!;
    expect(waypoints).toHaveLength(1);
    expect(waypoints[0]!.y).toBeGreaterThan(50);
    expect(waypoints[0]!.y).toBeLessThan(80);
    expect(route(input)[0]).toHaveLength(2);
  });

  it('turns once where one turn is enough', () => {
    expect(route({ nodes: [box('a', 0, 0), box('b', 400, 400)], groups: [], connections: [line('1', 'a', 'b')] })[0]).toHaveLength(3);
  });

  it('lays many lines between two boxes as even lanes, none crossing', () => {
    const connections = [0, 1, 2, 3, 4].map((i) => (i % 2 ? line(`l${i}`, 'a', 'b') : line(`l${i}`, 'b', 'a')));
    const lines = route({ nodes: [box('a', 0, 0, 180, 110), box('b', 420, 30, 180, 110)], groups: [], connections });
    const heights = lines.map((points) => points[0]!.y).sort((a, b) => a - b);
    expect(lines.every((points) => points.length === 2)).toBe(true);
    for (let i = 1; i < heights.length; i++) expect(heights[i]! - heights[i - 1]!).toBeCloseTo(LANE, 1);
  });

  it('carries a bundle round a corner without crossing itself', () => {
    const input = { nodes: [box('a', 0, 0), box('b', 500, 400)], groups: [], connections: [0, 1, 2, 3].map((i) => line(`l${i}`, 'a', 'b')) };
    const lines = drawn(input, routeLines(input).routes);
    expect(lines.every(({ points }) => points.length === 3)).toBe(true);
    expect(crossings(lines)).toBe(0);
    expect(closestLanes(lines)).toBeCloseTo(LANE, 1);
  });

  it('fans out of one box to many without a crossing', () => {
    const targets = [0, 1, 2, 3, 4, 5, 6];
    const input = {
      nodes: [box('a', 0, 330), ...targets.map((i) => box(`t${i}`, 460, i * 110))], groups: [], connections: targets.map((i) => line(`l${i}`, 'a', `t${i}`)),
    };
    const lines = drawn(input, routeLines(input).routes);
    expect(crossings(lines)).toBe(0);
    expect(closestLanes(lines)).toBeGreaterThan(LANE - 0.1);
  });
});

describe('routeLines — room', () => {
  it('keeps clear of a box in its way, on every hand', () => {
    const input = { nodes: [box('a', 0, 200), box('b', 300, 140, 160, 200), box('c', 600, 200)], groups: [], connections: [line('1', 'a', 'c')] };
    const [only] = drawn(input, routeLines(input).routes);
    expect(pathClearance(only!.points, [input.nodes[1]!.rect])).toBeGreaterThanOrEqual(MIN_CLEARANCE);
  });

  it('squeezes the lanes of a channel evenly when they do not fit', () => {
    // Six lines down a channel 60 wide, walled in by two long boxes.
    const wall = (id: string, x: number) => box(id, x, 0, 200, 900);
    const ends = [0, 1, 2, 3, 4, 5];
    const input: RouterInput = {
      nodes: [wall('w1', 0), wall('w2', 260), box('s', 100, -220, 260, 80), box('t', 100, 1040, 260, 80)], groups: [],
      connections: ends.map((i) => line(`l${i}`, 's', 't')),
    };
    const lines = drawn(input, routeLines(input).routes);
    const inside = lines.filter(({ points }) => points.some((p) => p.x > 200 && p.x < 260)).map(({ points }) => points.find((p) => p.x > 200 && p.x < 260)!.x).sort((a, b) => a - b);
    expect(inside.length).toBeGreaterThan(2);
    const gaps = inside.slice(1).map((x, i) => x - inside[i]!);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    expect(Math.min(...gaps)).toBeGreaterThan(5);
  });

  it('goes round a group neither end is in, and straight through the one both are in', () => {
    const nodes = [box('a', 0, 100), box('b', 700, 100)];
    const between = { id: 'g', x: 260, y: 60, width: 300, height: 160 };
    const round = drawn({ nodes, groups: [between], connections: [line('1', 'a', 'b')] }, routeLines({ nodes, groups: [between], connections: [line('1', 'a', 'b')] }).routes);
    expect(pathHitsObstacles(round[0]!.points, [between])).toBe(0);
    const around = { id: 'g', x: -50, y: 50, width: 960, height: 200 };
    expect(routeLines({ nodes, groups: [around], connections: [line('1', 'a', 'b')] }).routes.get('1')).toEqual([]);
  });

  it('goes through a wide group rather than far out of its way', () => {
    const nodes = [box('a', 0, 2000), box('b', 700, 2000)];
    const input = { nodes, groups: [{ id: 'g', x: 260, y: 0, width: 300, height: 4000 }], connections: [line('1', 'a', 'b')] };
    expect(routeLines(input).routes.get('1')).toEqual([]);
  });
});

describe('routeLines — lines that stay', () => {
  const nodes = [box('a', 0, 0), box('b', 500, 0), box('c', 0, 300), box('d', 500, 300)];
  const connections = [line('1', 'a', 'b'), line('2', 'a', 'b'), line('3', 'c', 'd')];

  it('leaves them out of the answer, and lays the others beside them', () => {
    const keep = new Map([['1', [{ x: 330, y: 40 }]]]);
    const { routes } = routeLines({ nodes, groups: [], connections }, { keep });
    expect([...routes.keys()]).toEqual(['2', '3']);
    const all = drawn({ nodes, groups: [], connections }, new Map([...routes, ...keep]));
    expect(closestLanes(all)).toBeGreaterThanOrEqual(LANE - 0.1);
  });

  it('routes only the ones asked for', () => {
    expect([...routeLines({ nodes, groups: [], connections }, { only: new Set(['3']) }).routes.keys()]).toEqual(['3']);
  });

  it('crosses a line a person drew far from where a router would as little as it can', () => {
    // Drawn from a to b by way of the bottom of the board, across the straight run from c to d.
    const keep = new Map([['1', [{ x: 80, y: 220 }, { x: 330, y: 220 }, { x: 330, y: 400 }, { x: 420, y: 400 }, { x: 420, y: 40 }]]]);
    const { routes } = routeLines({ nodes, groups: [], connections }, { keep });
    const lines = drawn({ nodes, groups: [], connections }, new Map([...routes, ...keep]));
    expect(crossings(lines)).toBeLessThanOrEqual(1);
    expect(closestLanes(lines)).toBeGreaterThan(5);
  });

  it('takes a line drawn at an angle for what it is', () => {
    const keep = new Map([['1', [{ x: 250, y: 200 }, { x: 330, y: 90 }]]]);
    expect(routeLines({ nodes, groups: [], connections }, { keep }).routes.size).toBe(2);
  });
});

describe('routeLines — lines that had a course', () => {
  const nodes = [box('a', 0, 0), box('b', 600, 300), box('c', 300, 420)];
  const connections = [line('1', 'a', 'b')];
  const over = [{ x: 680, y: 40 }];
  const under = [{ x: 80, y: 340 }];

  it('keeps the one it had of two as good', () => {
    for (const course of [over, under]) {
      const [only] = drawn({ nodes, groups: [], connections }, routeLines({ nodes, groups: [], connections }, { before: new Map([['1', course]]) }).routes);
      expect(only!.points[1]).toEqual({ x: course[0]!.x, y: course[0]!.y });
    }
  });

  it('leaves it for one that is clearly better, or when a box stands on it', () => {
    const round = [{ x: -60, y: 40 }, { x: -60, y: 700 }, { x: 680, y: 700 }];
    const [better] = drawn({ nodes, groups: [], connections }, routeLines({ nodes, groups: [], connections }, { before: new Map([['1', round]]) }).routes);
    expect(better!.points).toHaveLength(3);
    const blocked = { nodes: [...nodes, box('d', 300, 0)], groups: [], connections };
    const [clear] = drawn(blocked, routeLines(blocked, { before: new Map([['1', over]]) }).routes);
    expect(pathHitsObstacles(clear!.points, [blocked.nodes[3]!.rect])).toBe(0);
  });

  it('goes with its box, and the lines of other boxes stay', () => {
    let moved = 0;
    let lines = 0;
    for (const seed of SEEDS) {
      const input = scatter({ seed: seed + 400, boxes: 25, lines: 40 });
      const before = routeLines(input).routes;
      const gone = input.nodes[seed % input.nodes.length]!;
      const after = { ...input, nodes: input.nodes.map((n) => (n === gone ? { ...n, rect: { ...n.rect, x: n.rect.x + 24, y: n.rect.y + 12 } } : n)) };
      const { routes } = routeLines(after, { before });
      for (const one of input.connections) {
        if (one.sourceId === gone.id || one.targetId === gone.id) continue;
        lines++;
        const [was, is] = [before.get(one.id)!, routes.get(one.id)!];
        if (was.length !== is.length || was.some((p, i) => Math.hypot(p.x - is[i]!.x, p.y - is[i]!.y) > 40)) moved++;
      }
    }
    expect(moved / lines).toBeLessThan(0.05);
  });

  it('is the same whatever order the lists are in', () => {
    const input = scatter({ seed: 3, boxes: 25, lines: 45 });
    const before = routeLines(input).routes;
    const sorted = (routes: ReadonlyMap<string, Point[]>) => [...routes].sort(([a], [b]) => (a < b ? -1 : 1));
    const again = routeLines(shuffled(input, 9), { before: new Map([...before].reverse()) });
    expect(sorted(again.routes)).toEqual(sorted(routeLines(input, { before }).routes));
  });
});

describe('routeLines — what it will not answer for', () => {
  const nodes = [box('a', 0, 0), box('b', 400, 0), box('c', 400, 300)];

  it.each([['NaN', Number.NaN], ['infinite', Infinity], ['far off', 1e12]])('names the lines of a box at a place that is %s, and routes the rest', (_, x) => {
    const bad = { ...nodes[1]!, rect: { ...nodes[1]!.rect, x } };
    const { routes, skipped } = routeLines({ nodes: [nodes[0]!, bad, nodes[2]!], groups: [], connections: [line('1', 'a', 'b'), line('2', 'a', 'c')] });
    expect([...routes.keys()]).toEqual(['2']);
    expect(skipped).toEqual([{ connectorCount: 1, connectionIds: ['1'] }]);
  });

  it('leaves out a line to itself and one whose end is not on the board, without a word', () => {
    const { routes, skipped } = routeLines({ nodes, groups: [], connections: [line('1', 'a', 'a'), line('2', 'a', 'gone'), line('3', 'a', 'b')] });
    expect([...routes.keys()]).toEqual(['3']);
    expect(skipped).toEqual([]);
  });

  it('answers an empty board', () => {
    expect(routeLines({ nodes: [], groups: [], connections: [] })).toEqual({ routes: new Map(), skipped: [] });
  });

  it('draws a line between a box and one inside it straight', () => {
    expect(routeLines({ nodes: [box('out', 0, 0, 600, 400), box('in', 200, 100)], groups: [], connections: [line('1', 'out', 'in')] }).routes.get('1')).toEqual([]);
  });
});

describe('routeLines — out of work', () => {
  it('still goes round the boxes with a way for every line', () => {
    const input = scatter({ seed: 5, boxes: 30, lines: 60 });
    const { routes } = routeLines(input, { workLimit: 1 });
    expect(routes.size).toBe(60);
    const rects = [...rectsOf(input).values()];
    for (const { points, line: one } of drawn(input, routes)) expect(pathHitsObstacles(points, rects), one.id).toBe(0);
  });
});
