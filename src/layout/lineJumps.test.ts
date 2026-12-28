// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import type { Point } from '../model/types';
import { roundedPolylinePath } from '../model/routes';
import { lineJumps, pathWithJumps, type DrawnLine } from './lineJumps';
import { routeLines } from './router';
import { crossings, drawn, random, scatter } from './router/testing/boards';

const p = (x: number, y: number): Point => ({ x, y });
const level = (id: string, y: number, from = 0, to = 200): DrawnLine => ({ id, points: [p(from, y), p(to, y)] });
const upright = (id: string, x: number, from = 0, to = 200): DrawnLine => ({ id, points: [p(x, from), p(x, to)] });

describe('lineJumps', () => {
  it('has the level line hop over the upright one, and not the other way round', () => {
    const jumps = lineJumps([level('h', 100), upright('v', 50)]);
    expect([...jumps]).toEqual([['h', [{ segment: 0, at: { x: 50, y: 100 }, r: 6 }]]]);
  });

  it('gives the hops of a line in order along the board, each on its own leg', () => {
    const bent: DrawnLine = { id: 'h', points: [p(0, 100), p(120, 100), p(120, 40), p(200, 40)] };
    const jumps = lineJumps([bent, upright('v1', 160), upright('v2', 80), upright('v3', 30)], { radius: 4 }).get('h')!;
    expect(jumps.map(({ segment, at }) => [segment, at.x])).toEqual([[0, 30], [0, 80], [2, 160]]);
    expect(jumps.every(({ r }) => r === 4)).toBe(true);
  });

  it.each<[string, DrawnLine[]]>([
    ['a line that ends on another', [level('h', 100), upright('v', 50, 100, 200)]],
    ['two that leave one point', [{ id: 'a', points: [p(0, 0), p(100, 0)] }, { id: 'b', points: [p(0, 0), p(0, 100)] }]],
    ['two that run along each other', [level('a', 100), level('b', 100, 50, 300)]],
    ['a corner resting on a line', [level('h', 100), { id: 'c', points: [p(50, 0), p(50, 100), p(150, 100)] }]],
    ['a line drawn at an angle', [level('h', 100), { id: 'd', points: [p(0, 0), p(200, 200)] }]],
    ['a line and itself', [{ id: 'loop', points: [p(0, 100), p(200, 100), p(200, 0), p(100, 0), p(100, 200)] }]],
  ])('has no hop for %s', (_, lines) => {
    expect(lineJumps(lines).size).toBe(0);
  });

  it('finds every crossing there is, on routed boards and on noise', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const input = scatter({ seed, boxes: 24, lines: 50 });
      const routed = drawn(input, routeLines(input).routes);
      expect(count(lineJumps(routed.map(({ line, points }) => ({ id: line.id, points })))), `board ${seed}`).toBe(crossings(routed));
      const next = random(seed);
      const at = () => Math.round(next() * 60) * 10;
      const noise = Array.from({ length: 80 }, (_, i) => {
        const [x, y, z] = [at(), at(), at()];
        return { id: `${i}`, points: i % 2 ? [p(x, y), p(z, y)] : [p(x, y), p(x, z)] };
      });
      expect(count(lineJumps(noise)), `noise ${seed}`).toBe(crossings(noise));
    }
  });

  const count = (jumps: ReturnType<typeof lineJumps>) => [...jumps.values()].reduce((sum, held) => sum + held.length, 0);
});

describe('pathWithJumps', () => {
  const bent = [p(0, 0), p(100, 0), p(100, 80), p(103, 80), p(240, 80)];

  it.each([0, 8, 24])('is the rounded path to the letter without a hop (radius %i)', (radius) => {
    for (const points of [bent, bent.slice(0, 2), bent.slice(0, 1), []]) {
      expect(pathWithJumps(points, radius)).toBe(roundedPolylinePath([...points], radius));
      expect(pathWithJumps(points, radius, [])).toBe(roundedPolylinePath([...points], radius));
    }
  });

  const hop = (x: number, segment = 0, r = 6) => ({ segment, at: p(x, 0), r });
  const run = [p(0, 0), p(100, 0)];

  it('arcs up over a hop, whichever way the line is drawn', () => {
    expect(pathWithJumps(run, 8, [hop(50)])).toBe('M 0,0 L 44,0 A 6,6 0 0 1 56,0 L 100,0');
    expect(pathWithJumps([...run].reverse(), 8, [hop(50)])).toBe('M 100,0 L 56,0 A 6,6 0 0 0 44,0 L 0,0');
  });

  it('draws two hops too near each other as one wide flat one, and two far enough as two', () => {
    expect(pathWithJumps(run, 8, [hop(40), hop(53)])).toBe('M 0,0 L 34,0 A 12.5,6 0 0 1 59,0 L 100,0');
    expect(pathWithJumps(run, 8, [hop(40), hop(54)]).match(/A/g)).toHaveLength(2);
  });

  it('leaves out a hop with no room beside an end or a rounded corner', () => {
    expect(pathWithJumps(run, 8, [hop(4), hop(97)])).toBe('M 0,0 L 100,0');
    const corner = [p(0, 0), p(100, 0), p(100, 100)];
    expect(pathWithJumps(corner, 10, [hop(88)])).toBe(roundedPolylinePath(corner, 10));
    expect(pathWithJumps(corner, 10, [hop(80)])).toContain('A 6,6');
  });

  it('puts a hop on the leg it is about', () => {
    const step = [p(0, 0), p(60, 0), p(60, 50), p(200, 50)];
    expect(pathWithJumps(step, 0, [{ segment: 2, at: p(130, 50), r: 6 }])).toBe('M 0,0 L 60,0 L 60,50 L 124,50 A 6,6 0 0 1 136,50 L 200,50');
  });
});
