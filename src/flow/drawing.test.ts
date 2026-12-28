// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { CLOSEST, dotLevels, dotOffset, dotRadius } from './dots'
import { markerId, markersOf } from './markers'
import { resized, snapped } from './resize'

describe('a card made larger or smaller', () => {
  const rect = { x: 100, y: 100, width: 200, height: 120 }
  const limits = { minWidth: 80, minHeight: 60, maxWidth: 400, maxHeight: 300 }

  it('moves the side in hand and leaves the one across from it', () => {
    expect(resized(rect, ['right'], { x: 30, y: 99 }, limits)).toEqual({ ...rect, width: 230 })
    expect(resized(rect, ['top', 'left'], { x: -10, y: 20 }, limits)).toEqual({ x: 90, y: 120, width: 210, height: 100 })
  })

  it('stops at its limits without pushing the card along', () => {
    expect(resized(rect, ['left'], { x: 500, y: 0 }, limits)).toEqual({ ...rect, x: 220, width: 80 })
    expect(resized(rect, ['top'], { x: 0, y: -500 }, limits)).toEqual({ ...rect, y: -80, height: 300 })
    expect(resized(rect, ['bottom'], { x: 0, y: -500 }, limits)).toEqual({ ...rect, height: 60 })
  })

  it('goes to the nearest place of a grid', () => {
    expect(snapped({ x: 40, y: -12 }, [26, 26])).toEqual({ x: 52, y: 0 })
  })
})

describe('the dots behind a board', () => {
  it('are never closer than can be told apart, down to the least zoom', () => {
    for (let zoom = 4; zoom > 0.02; zoom *= 0.93) expect(dotLevels(26, zoom).fine).toBeGreaterThanOrEqual(CLOSEST)
  })

  it('lose half of them at a time, faded out by the time they go', () => {
    const before = dotLevels(26, (CLOSEST + 0.01) / 26)
    const after = dotLevels(26, (CLOSEST - 0.01) / 26)
    expect(before.strength).toBeLessThan(0.01)
    // The wide grid takes the fine one's place where it stands, at full strength.
    expect(after.fine).toBeCloseTo(before.wide, 1)
    expect(after.strength).toBeGreaterThan(0.99)
  })

  it('are all there at 100%, on the round places of the board', () => {
    expect(dotLevels(26, 1)).toEqual({ fine: 26, strength: 1, wide: 52 })
    expect(dotOffset(-30, 26)).toBe(22)
    expect(dotOffset(30, 26)).toBe(4)
  })

  it('stay dots', () => {
    expect(dotRadius(1.4, 0.02)).toBe(0.6)
    expect(dotRadius(1.4, 1)).toBe(0.7)
    expect(dotRadius(1.4, 40)).toBe(2)
  })

  it('answer for a board with no size', () => {
    expect(dotLevels(0, 1).strength).toBe(0)
  })
})

describe('arrowheads', () => {
  it('are defined once for all that look the same, by a name a url can hold', () => {
    const red = { type: 'arrowclosed', color: 'rgb(1, 2, 3)', width: 16 } as const
    const found = markersOf('c', [
      { id: '1', source: 'a', target: 'b', markerEnd: red }, { id: '2', source: 'a', target: 'b', markerStart: { ...red }, markerEnd: { type: 'arrow' } },
    ])
    expect(found.size).toBe(2)
    expect(markerId('c', red)).toMatch(/^[\w-]+$/)
  })
})
