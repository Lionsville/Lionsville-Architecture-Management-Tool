// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { orderOf } from './order';
import type { Axis, Path } from './paths';
import { straighten } from './straighten';

/** A path by the coordinate of each run, the first of them on `first`. */
function path(id: string, first: Axis, start: number, track: number[], end: number): Path {
  const axes = track.map((_, k) => ((k + first) % 2) as Axis);
  return { id, sourceId: `${id}s`, targetId: `${id}t`, axes, track, at: [...track], start, end, startSide: 'right', endSide: 'left', fixed: false };
}

describe('orderOf', () => {
  it('keeps the order the search found for runs on two tracks', () => {
    const a = path('a', 1, 0, [100], 300);
    const b = path('b', 1, 0, [120], 300);
    expect(orderOf(a, 0, b, 0)).toBeLessThan(0);
    expect(orderOf(b, 0, a, 0)).toBeGreaterThan(0);
  });

  it('puts the one that turns off to the left on the left', () => {
    // Both come down x = 100; `a` turns left at y = 300 and `b` right, or `b` goes on.
    const left = path('a', 1, 0, [100, 300], 0);
    const right = path('b', 1, 0, [100, 300], 200);
    const on = path('c', 1, 0, [100], 500);
    expect(orderOf(left, 0, right, 0)).toBeLessThan(0);
    expect(orderOf(left, 0, on, 0)).toBeLessThan(0);
    expect(orderOf(right, 0, on, 0)).toBeGreaterThan(0);
    expect(orderOf(on, 0, right, 0)).toBeLessThan(0);
  });

  it('carries the order round a corner both turn, so that the inner one stays inner', () => {
    // Down x = 100, right along y = 300, and there one goes up and the other down.
    const up = path('a', 1, 0, [100, 300, 400], 100);
    const down = path('b', 1, 0, [100, 300, 400], 600);
    expect(orderOf(up, 1, down, 1)).toBeLessThan(0);
    // On y the upper one is the one that goes up; coming down to it, that one is on the right.
    expect(orderOf(up, 0, down, 0)).toBeGreaterThan(0);
  });

  it('gives two lines with one way one order all along it, however either is drawn', () => {
    const a = path('a', 1, 0, [100, 300, 400], 600);
    const b = path('b', 1, 0, [100, 300, 400], 600);
    const back: Path = { ...b, axes: [...b.axes].reverse(), track: [...b.track].reverse(), at: [...b.at].reverse(), start: b.end, end: b.start };
    for (const [other, at] of [[b, (k: number) => k], [back, (k: number) => 2 - k]] as const) {
      const signs = [0, 1, 2].map((k) => Math.sign(orderOf(a, k, other, at(k))));
      // Down, right, down: outer on one leg is inner on the next.
      expect(signs[0]).toBe(-signs[1]!);
      expect(signs[1]).toBe(-signs[2]!);
    }
  });
});

describe('straighten', () => {
  const free = () => undefined;

  it('takes out a step too small to say anything', () => {
    const one = path('a', 1, 0, [100, 300, 108], 600);
    expect(straighten([one], [], free)).toBe(true);
    expect(one).toMatchObject({ at: [100], axes: [1] });
  });

  it('keeps one that a box asks for, one that another line does, and one worth seeing', () => {
    const step = () => path('a', 1, 0, [100, 300, 108], 600);
    const beside = [{ x: 0, y: 400, width: 94, height: 100 }, { x: 116, y: 100, width: 100, height: 100 }];
    expect(straighten([step()], beside, free)).toBe(false);
    expect(straighten([step(), path('b', 1, 400, [97], 600), path('c', 1, 0, [111], 200)], [], free)).toBe(false);
    expect(straighten([path('a', 1, 0, [100, 300, 130], 600)], [], free)).toBe(false);
  });
});
