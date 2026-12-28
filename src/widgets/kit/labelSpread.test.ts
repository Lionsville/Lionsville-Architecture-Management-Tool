// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it, vi } from 'vitest'
import { standOnLines } from './labelSpread'
import type { LabelBox } from './labelSpread'

const box = (id: string, x: number, y: number, width = 40, height = 20): LabelBox => ({ id, x, y, width, height })
/** A level line at this height, from 0 to 400, a point every ten. */
const level = (y: number) => Array.from({ length: 41 }, (_, i) => ({ x: i * 10, y }))

describe('labels on their lines', () => {
  it('stay where nothing is in the way, and their lines are not even asked for', () => {
    const lineOf = vi.fn(() => level(10))
    expect(standOnLines([box('a', 0, 0), box('b', 200, 0)], lineOf, [box('card', 100, 100)]).size).toBe(0)
    expect(lineOf).not.toHaveBeenCalled()
  })

  it('slide along their own line, no further than they must, and never off it', () => {
    // On a card from 100 to 200: the nearest place clear of it is just past its end.
    const moved = standOnLines([box('a', 150, 0)], () => level(10), [box('card', 100, -20, 100, 60)]).get('a')!
    expect(moved.dy).toBe(0)
    expect(150 + moved.dx).toBeGreaterThanOrEqual(202)
    expect(150 + moved.dx).toBeLessThanOrEqual(212)
  })

  it('let the one that stands clear keep its place, and move the other', () => {
    const moved = standOnLines([box('a', 0, 0), box('b', 20, 0)], () => level(10))
    expect(moved.has('a')).toBe(false)
    expect(moved.get('b')).toMatchObject({ dy: 0 })
  })

  it('lie over another label before a card, and stay where the line has no clear place at all', () => {
    const short = [{ x: 20, y: 10 }]
    expect(standOnLines([box('a', 0, 0), box('b', 4, 0)], () => short).size).toBe(0)
    expect(standOnLines([box('a', 100, 0)], () => short, [box('card', 90, 0, 60, 60)]).get('a')).toEqual({ dx: -100, dy: 0 })
    expect(standOnLines([box('a', 100, 0)], () => [{ x: 120, y: 10 }], [box('card', 90, 0, 60, 60)]).size).toBe(0)
  })
})
