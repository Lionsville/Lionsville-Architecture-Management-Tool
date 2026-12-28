// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { printViewport, PRINT_ROOM, viewportOverNodes } from './fitAll'

const card = (id: string, x: number, y: number): Node => ({ id, position: { x, y }, width: 200, height: 100, data: {} })

describe('the board framed for the browser’s Print', () => {
  it('puts a wide board whole into the sheet’s room, from its top left', () => {
    const viewport = printViewport([card('a', 100, 50), card('b', 2900, 50)])!
    // 3000 wide in the board's units into the room's width, inside its margin.
    expect(100 * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0)
    expect((2900 + 200) * viewport.zoom + viewport.x).toBeLessThanOrEqual(PRINT_ROOM.width)
  })

  it('frames the sheet drawn round the cards as well, so a band’s heading above them prints', () => {
    const viewport = printViewport([card('a', 0, 0)], PRINT_ROOM, { x: 0, y: -400, width: 1400, height: 900 })!
    expect(-400 * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0)
    expect(1400 * viewport.zoom + viewport.x).toBeLessThanOrEqual(PRINT_ROOM.width)
  })

  it('never prints a small board larger than it is, and frames nothing where there is nothing', () => {
    expect(printViewport([card('a', 0, 0)])!.zoom).toBe(1)
    expect(printViewport([])).toBeUndefined()
  })
})

describe('a board framed in the window (ADR-0053)', () => {
  it('shows all of a board however large it is, and never magnifies a small one', () => {
    const wide = [card('a', 0, 0), card('b', 5500, 2400)]
    const view = viewportOverNodes(wide, 1200, 800)!
    expect(view.zoom).toBeLessThan(0.3)
    expect(view.x).toBeGreaterThanOrEqual(0)
    expect(5700 * view.zoom + view.x).toBeLessThanOrEqual(1200)
    expect(2500 * view.zoom + view.y).toBeLessThanOrEqual(800)
    expect(viewportOverNodes([card('a', 0, 0)], 1200, 800)!.zoom).toBe(1)
  })
})
