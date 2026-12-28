// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import type { Transform } from './types'
import {
  between, centredOn, cssTransform, drawnRegion, edgePan, framing, shownRect, toBoard, toPane, wheelPan, wheelZoom, zoomedAbout,
} from './viewport'

const PANE = { width: 1000, height: 600 }

describe('where a point is', () => {
  it('goes to the board and back to the same pixel, at both ends of the zoom', () => {
    for (const zoom of [0.02, 0.6, 1, 4]) {
      const transform: Transform = [37, -412, zoom]
      const back = toPane(toBoard({ x: 613, y: 91 }, transform), transform)
      expect(back.x).toBeCloseTo(613, 6)
      expect(back.y).toBeCloseTo(91, 6)
    }
  })

  it('is said to the page as a move and then a scale', () => {
    expect(cssTransform([10, -20, 0.5])).toBe('translate(10px, -20px) scale(0.5)')
  })
})

describe('zooming about a point', () => {
  it('keeps what is under the pointer under it', () => {
    const at = { x: 700, y: 150 }
    const before: Transform = [-120, 60, 0.8]
    for (const to of [0.02, 0.5, 4]) {
      const after = zoomedAbout(before, at, to)
      expect(after[2]).toBe(to)
      expect(toBoard(at, after).x).toBeCloseTo(toBoard(at, before).x, 6)
      expect(toBoard(at, after).y).toBeCloseTo(toBoard(at, before).y, 6)
    }
  })
})

describe('the wheel', () => {
  const wheel = (change: Partial<WheelEvent>) => ({ deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ...change })

  it('moves the board against the wheel, both ways at once', () => {
    expect(wheelPan(wheel({ deltaX: 40, deltaY: -100 }))).toEqual({ x: -20, y: 50 })
  })

  it('goes sideways with Shift, where it only goes up and down', () => {
    expect(wheelPan(wheel({ deltaY: 100, shiftKey: true }))).toEqual({ x: -50, y: 0 })
    expect(wheelPan(wheel({ deltaX: 10, deltaY: 100, shiftKey: true }))).toEqual({ x: -5, y: -50 })
  })

  it('counts lines as more than pixels', () => {
    expect(wheelPan(wheel({ deltaY: 3, deltaMode: 1 })).y).toBe(-30)
  })

  it('zooms a tenth for a notch, however large, and follows a pinch', () => {
    expect(wheelZoom({ deltaY: -120, deltaMode: 0 })).toBe(1.1)
    expect(wheelZoom({ deltaY: 400, deltaMode: 0 })).toBeCloseTo(1 / 1.1)
    expect(wheelZoom({ deltaY: -2, deltaMode: 0 })).toBeCloseTo(1.02, 3)
    expect(wheelZoom({ deltaY: 0, deltaMode: 0 })).toBe(1)
  })
})

describe('framing a rectangle', () => {
  const range = { minZoom: 0.05, maxZoom: 4 }

  it('shows all of it, in the middle', () => {
    const rect = { x: -500, y: 200, width: 4000, height: 900 }
    const { x, y, zoom } = framing(rect, PANE, range, 0.1)!
    const shown = shownRect([x, y, zoom], PANE)
    expect(shown.x).toBeLessThan(rect.x)
    expect(shown.x + shown.width).toBeGreaterThan(rect.x + rect.width)
    expect(shown.x + shown.width / 2).toBeCloseTo(rect.x + rect.width / 2)
    expect(shown.y + shown.height / 2).toBeCloseTo(rect.y + rect.height / 2)
  })

  it('stops at the range, and has no answer in a pane that is not shown', () => {
    expect(framing({ x: 0, y: 0, width: 1, height: 1 }, PANE, range)!.zoom).toBe(4)
    expect(framing({ x: 0, y: 0, width: 1e6, height: 1 }, PANE, range)!.zoom).toBe(0.05)
    expect(framing({ x: 0, y: 0, width: 10, height: 10 }, { width: 0, height: 600 }, range)).toBeUndefined()
  })

  it('puts a point in the middle', () => {
    expect(centredOn({ x: 100, y: 50 }, PANE, 2)).toEqual({ x: 300, y: 200, zoom: 2 })
  })
})

describe('on the way from one place to another', () => {
  const from: Transform = [0, 0, 1]
  const to: Transform = [-300, -120, 2.5]

  it('starts where it was and ends exactly where it was sent', () => {
    expect(between(from, to, 0)).toEqual(from)
    expect(between(from, to, 1)).toBe(to)
  })

  it('holds the one point still that stands still between the two', () => {
    // The point of the board drawn at the same pixel at both ends.
    const still = { x: (to[0] - from[0]) / (from[2] - to[2]), y: (to[1] - from[1]) / (from[2] - to[2]) }
    const at = toPane(still, from)
    for (const t of [0.2, 0.5, 0.9]) {
      const now = toPane(still, between(from, to, t))
      expect(now.x).toBeCloseTo(at.x, 6)
      expect(now.y).toBeCloseTo(at.y, 6)
    }
  })

  it('slides at one zoom, always onward', () => {
    const slid = [0.1, 0.4, 0.8].map((t) => between([0, 0, 0.6], [100, 0, 0.6], t))
    expect(slid.every(([, , zoom]) => Math.abs(zoom - 0.6) < 1e-9)).toBe(true)
    expect(slid[0][0]).toBeLessThan(slid[1][0])
    expect(slid[1][0]).toBeLessThan(slid[2][0])
  })
})

describe('a drag held at the edge of the pane', () => {
  it('moves the board in from that edge, faster the nearer, and not in the middle', () => {
    expect(edgePan({ x: 500, y: 300 }, PANE)).toEqual({ x: 0, y: 0 })
    expect(edgePan({ x: 0, y: 300 }, PANE).x).toBe(15)
    expect(edgePan({ x: 20, y: 300 }, PANE).x).toBe(7.5)
    expect(edgePan({ x: 1100, y: 590 }, PANE)).toEqual({ x: -15, y: -11.25 })
  })

  it('is nothing on a pane that is all edge', () => {
    expect(edgePan({ x: 0, y: 0 }, { width: 0, height: 0 })).toEqual({ x: 0, y: 0 })
  })
})

describe('what is drawn of a large board', () => {
  const shown = { x: 0, y: 0, width: 1000, height: 600 }

  it('is the window and half of it more on every side', () => {
    expect(drawnRegion(shown, undefined)).toEqual({ x: -500, y: -300, width: 2000, height: 1200 })
  })

  it('is the same object while the window stays inside it, and another once it does not', () => {
    const held = drawnRegion(shown, undefined)
    expect(drawnRegion({ ...shown, x: 400 }, held)).toBe(held)
    expect(drawnRegion({ ...shown, x: 600 }, held)).not.toBe(held)
  })

  it('is worked out afresh once the window has zoomed far into it', () => {
    const held = drawnRegion(shown, undefined)
    expect(drawnRegion({ x: 0, y: 0, width: 500, height: 300 }, held).width).toBe(1000)
  })
})
