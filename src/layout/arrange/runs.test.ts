// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { gridOf, lay } from './grid';
import { crossingsOf, openGaps, runsOf } from './runs';

const STEP = { x: 236, y: 156 };
/** Boxes 200 × 120, 36 apart, in rows of so many. */
function rows(columns: number, count: number) {
  const grid = gridOf(Array.from({ length: Math.ceil(count / columns) }, (_, row) =>
    Array.from({ length: columns }, (__, col) => row * columns + col).filter((node) => node < count)), { x: 36, y: 36 });
  const sizes = { width: new Array<number>(count).fill(200), height: new Array<number>(count).fill(120) };
  return { grid, sizes, laid: lay(grid, sizes) };
}

describe('runsOf', () => {
  it('runs straight between neighbours', () => {
    const { laid, sizes } = rows(2, 4);
    const { runs, bends, length } = runsOf(laid, sizes, [{ a: 0, b: 1 }, { a: 0, b: 2 }], STEP);
    expect(runs).toHaveLength(2);
    expect(bends).toBe(0);
    expect(length).toBeCloseTo(2);
  });

  it('goes round a box that is in the way', () => {
    const { laid, sizes } = rows(3, 6);
    const { runs } = runsOf(laid, sizes, [{ a: 0, b: 2 }], STEP);
    expect(runs.some((run) => run.along === 'h' && run.at > 120 && run.at < 156)).toBe(true);
  });
});

describe('crossingsOf', () => {
  const across = { along: 'h' as const, at: 50, from: 0, to: 100, link: 0 };
  const down = { along: 'v' as const, at: 50, from: 100, to: 0, link: 1 };

  it('counts two lines that cross, whichever way they run', () => {
    expect(crossingsOf([across, down], [{ a: 0, b: 1 }, { a: 2, b: 3 }])).toBe(1);
  });

  it('lets off two that share an end, and two that only touch', () => {
    expect(crossingsOf([across, down], [{ a: 0, b: 1 }, { a: 1, b: 3 }])).toBe(0);
    expect(crossingsOf([across, { ...down, to: 50 }], [{ a: 0, b: 1 }, { a: 2, b: 3 }])).toBe(0);
  });
});

describe('openGaps', () => {
  const along = (from: number, to: number, link: number) => ({ along: 'h' as const, at: 138, from, to, link });

  it('gives a lane to each line that lies beside another, and leaves the gap one line has to itself', () => {
    const one = rows(3, 6);
    openGaps(one.laid, [along(0, 600, 0)]);
    expect(one.grid.rowGaps).toEqual([36]);
    const three = rows(3, 6);
    openGaps(three.laid, [along(0, 600, 0), along(100, 500, 1), along(200, 400, 2)]);
    expect(three.grid.rowGaps).toEqual([3 * 14 + 24]);
    expect(three.grid.colGaps).toEqual([36, 36]);
  });

  it('counts lines that follow each other along the gap as one lane', () => {
    const { grid, laid } = rows(3, 6);
    openGaps(laid, [along(0, 200, 0), along(200, 400, 1), along(400, 600, 2)]);
    expect(grid.rowGaps).toEqual([36]);
  });
});
