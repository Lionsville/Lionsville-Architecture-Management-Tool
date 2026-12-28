// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest';
import { settle, type Gap, type Slot } from './settle';
import { random } from './testing/boards';

const slot = (wish: number, low = -Infinity, high = Infinity, clear = 0): Slot =>
  ({ at: wish, wish, weight: 1, low, high, lowClear: clear, highClear: clear, fixed: false });
const row = (count: number, size = 14): Gap[] => Array.from({ length: count - 1 }, (_, i) => ({ before: i, after: i + 1, size }));
const places = (slots: Slot[], gaps: Gap[]) => [...settle(slots, gaps)].map((at) => Math.round(at * 10) / 10);

describe('settle', () => {
  it('gives a slot with nobody beside it its wish, between its walls', () => {
    expect(places([slot(50), slot(0, 10, 100, 16), slot(200, 10, 100, 16)], [])).toEqual([50, 26, 84]);
  });

  it('puts a slot in the middle of a channel narrower than its clearances', () => {
    expect(places([slot(0, 0, 20, 16)], [])).toEqual([10]);
  });

  it('spreads slots with one wish evenly about it', () => {
    expect(places([slot(100), slot(100), slot(100)], row(3))).toEqual([86, 100, 114]);
  });

  it('moves nobody who has room', () => {
    expect(places([slot(0), slot(50), slot(200)], row(3))).toEqual([0, 50, 200]);
  });

  it('gives up clearance before it squeezes the lanes, and squeezes them evenly', () => {
    // Three lanes take 28; with 12 on either hand that fits 52, and with 16 it would not.
    const roomy = places([slot(26, 0, 54, 16), slot(26, 0, 54, 16), slot(26, 0, 54, 16)], row(3));
    expect(roomy[1]! - roomy[0]!).toBe(14);
    expect(roomy[0]!).toBeGreaterThanOrEqual(12);
    const tight = places([slot(15, 0, 30, 16), slot(15, 0, 30, 16), slot(15, 0, 30, 16)], row(3));
    expect(tight[1]! - tight[0]!).toBeCloseTo(tight[2]! - tight[1]!, 1);
    expect(tight[0]!).toBeGreaterThan(4);
    expect(tight[2]!).toBeLessThan(26);
  });

  it('squeezes only the chain that does not fit', () => {
    const [a, b, c, d] = places([slot(10, 0, 20), slot(10, 0, 20), slot(10, 0, 20), slot(20, -100, 200)], row(4)) as [number, number, number, number];
    expect(c - a).toBeLessThan(20.1);
    expect(b - a).toBeLessThan(14);
    expect(d - c).toBeCloseTo(14, 1);
  });

  it('makes way for a line that is drawn already, and moves it for none', () => {
    const drawn = { ...slot(100), fixed: true };
    expect(places([slot(98), drawn, slot(101)], row(3))).toEqual([86, 100, 114]);
  });

  it('keeps lines apart that ask to be before one another in a ring', () => {
    const at = places([slot(0), slot(0), slot(0)], [...row(3), { before: 2, after: 0, size: 14 }]).sort((a, b) => a - b);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(13.9);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(13.9);
  });

  it('never puts a slot through its wall, whatever is asked of it', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const slots = Array.from({ length: 12 }, () => {
        const low = next() * 200;
        return slot(next() * 300, low, low + 10 + next() * 100, 16);
      });
      const gaps = Array.from({ length: 20 }, () => ({ before: Math.floor(next() * 12), after: Math.floor(next() * 12), size: 14 })).filter((g) => g.before !== g.after);
      settle(slots, gaps).forEach((at, i) => {
        expect(at, `seed ${seed}`).toBeGreaterThanOrEqual(slots[i]!.low - 1e-6);
        expect(at, `seed ${seed}`).toBeLessThanOrEqual(slots[i]!.high + 1e-6);
      });
    }
  });
});
