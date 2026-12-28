// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { draggedFrame, frameOn, fromMap, LARGEST, mapOf, mappedBounds, onMap, SMALLEST, SMALLEST_FRAME } from './minimap'
import type { Transform } from './types'
import { toBoard } from './viewport'

const PANE = { width: 1200, height: 800 }
/** A board of 3,000 by 1,500, its first card off the origin. */
const CARDS = [{ x: 100, y: 200, width: 200, height: 130 }, { x: 2900, y: 1570, width: 200, height: 130 }]

describe('the scale of the map', () => {
  it('is the board\'s: no place the window stands is asked for it', () => {
    const map = mapOf(mappedBounds(CARDS))
    // The one thing about the map that moves is the frame.
    const frames = [[0, 0, 1], [-900, 300, 1], [5000, 5000, 0.1], [-40, -80, 3]].map((at) => frameOn(map, at as unknown as Transform, PANE))
    expect(new Set(frames.map(({ x, y }) => `${x},${y}`)).size).toBe(4)
    expect(mapOf(mappedBounds(CARDS))).toEqual(map)
  })

  it('gives the box the board\'s proportions, as large as there is room for', () => {
    const wide = mapOf(mappedBounds(CARDS))
    expect(wide.width).toBe(LARGEST.width)
    expect(wide.width / wide.height).toBeCloseTo(3240 / 1740, 1)
    const square = mapOf(mappedBounds([{ x: 0, y: 0, width: 1000, height: 1000 }]))
    expect(square).toMatchObject({ width: LARGEST.height, height: LARGEST.height })
  })

  it('centres a board very tall or very wide in the least box', () => {
    const tall = mapOf(mappedBounds([{ x: 0, y: 0, width: 100, height: 5000 }]))
    expect(tall.width).toBe(SMALLEST.width)
    expect(onMap({ x: 50, y: 0, width: 0, height: 0 }, tall).x).toBeCloseTo(SMALLEST.width / 2)
    const wide = mapOf(mappedBounds([{ x: 0, y: 0, width: 5000, height: 50 }]))
    expect(wide.height).toBe(SMALLEST.height)
    expect(onMap({ x: 0, y: 25, width: 0, height: 0 }, wide).y).toBeCloseTo(SMALLEST.height / 2)
  })

  it('takes in the sheet as well as the cards, and has a size with nothing on it', () => {
    const sheet = { x: 0, y: 0, width: 4000, height: 2000 }
    expect(mappedBounds(CARDS, sheet)).toEqual(mappedBounds([sheet]))
    const nothing = mapOf(mappedBounds([]))
    expect(Number.isFinite(nothing.scale)).toBe(true)
    expect(nothing.width).toBeGreaterThan(0)
  })

  it('goes from the board to the map and back', () => {
    const map = mapOf(mappedBounds(CARDS))
    const at = onMap({ x: 1234, y: 567, width: 0, height: 0 }, map)
    expect(fromMap(at, map).x).toBeCloseTo(1234)
    expect(fromMap(at, map).y).toBeCloseTo(567)
  })
})

describe('the frame', () => {
  const map = mapOf(mappedBounds(CARDS))

  it('is where the window is, and moves with it by as much', () => {
    const before = frameOn(map, [-800, -400, 1], PANE)
    const window = onMap({ x: 800, y: 400, width: 1200, height: 800 }, map)
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(before[side]).toBeCloseTo(window[side])
    const after = frameOn(map, [-1000, -400, 1], PANE)
    expect(after.x - before.x).toBeCloseTo(200 * map.scale)
    expect(after.width).toBeCloseTo(before.width)
  })

  it('is cut at the map\'s edge, and fills the map when the window shows more than the board', () => {
    const cut = frameOn(map, [600, -400, 1], PANE)
    expect(cut.x).toBe(0)
    expect(cut.width).toBeLessThan(1200 * map.scale)
    expect(frameOn(map, [500, 300, 0.05], PANE)).toEqual({ x: 0, y: 0, width: map.width, height: map.height })
  })

  it('keeps a size a person can see and take hold of, about the same middle', () => {
    const near = frameOn(map, [-1600 * 4, -900 * 4, 4], { width: 200, height: 160 })
    expect(near).toMatchObject({ width: SMALLEST_FRAME, height: SMALLEST_FRAME })
    const middle = onMap({ x: 1625, y: 920, width: 0, height: 0 }, map)
    expect(near.x + near.width / 2).toBeCloseTo(middle.x)
    expect(near.y + near.height / 2).toBeCloseTo(middle.y)
  })

  it('stands at the edge the window left the board by', () => {
    const away = frameOn(map, [-9000, 0, 1], PANE)
    expect(away.x + away.width).toBe(map.width)
    expect(away.width).toBe(SMALLEST_FRAME)
  })
})

describe('dragging the frame', () => {
  const map = mapOf(mappedBounds(CARDS))

  it('takes the board as far as the frame went, at any zoom', () => {
    for (const zoom of [0.3, 1, 4]) {
      const start = { x: -800 * zoom, y: -500 * zoom, zoom }
      const now = draggedFrame(start, { x: 20, y: -5 }, map)
      const corner = (at: { x: number; y: number }) => toBoard({ x: 0, y: 0 }, [at.x, at.y, zoom])
      expect(corner(now).x - corner(start).x).toBeCloseTo(20 / map.scale)
      expect(corner(now).y - corner(start).y).toBeCloseTo(-5 / map.scale)
      expect(now.zoom).toBe(zoom)
    }
  })
})
