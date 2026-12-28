// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { entered, GESTURE_GAP_MS, landingOn, left, OneLevelAGesture } from './depths'

const pane = { width: 1200, height: 800 }
const card = { id: 'a', rect: { x: 100, y: 100, width: 200, height: 130 } }
/** The viewport with the card's middle in the pane's. */
const over = (zoom: number) => ({ zoom, x: 600 - 200 * zoom, y: 400 - 165 * zoom })
const middle = { x: 600, y: 400 }

describe('zooming into a card', () => {
  it('goes in once the card takes most of the pane, under the pointer', () => {
    expect(entered([card], over(1.5), pane, middle)).toBeUndefined()
    expect(entered([card], over(3.8), pane, middle)).toBe(card)
    expect(entered([card], over(3.8), pane, { x: 20, y: 20 })).toBeUndefined()
  })

  it('goes in on a pane so large that no card fills it', () => {
    const wall = { width: 5000, height: 3000 }
    expect(entered([card], over(3), wall, middle)).toBe(card)
    expect(entered([card], over(3), { width: 0, height: 0 }, middle)).toBeUndefined()
  })
})

describe('zooming out of an inner view', () => {
  it('comes out when all of it is small both ways', () => {
    const bounds = { x: 0, y: 0, width: 2000, height: 500 }
    expect(left(bounds, { x: 0, y: 0, zoom: 0.5 }, pane)).toBe(false)
    expect(left(bounds, { x: 0, y: 0, zoom: 0.2 }, pane)).toBe(true)
    expect(left(undefined, { x: 0, y: 0, zoom: 0.1 }, pane)).toBe(false)
  })

  it('stands on the card it came out of, with room round it, and does not go straight back in', () => {
    const at = landingOn(card.rect, pane)
    expect(200 * at.zoom + at.x).toBeCloseTo(600)
    expect(165 * at.zoom + at.y).toBeCloseTo(400)
    expect(entered([card], at, pane, middle)).toBeUndefined()
  })
})

describe('one gesture', () => {
  it('goes one level, however long its wheel runs on', () => {
    const gesture = new OneLevelAGesture()
    expect(gesture.spent(0)).toBe(false)
    gesture.go()
    expect(gesture.spent(50)).toBe(true)
    expect(gesture.spent(50 + GESTURE_GAP_MS)).toBe(true)
    expect(gesture.spent(60 + 3 * GESTURE_GAP_MS)).toBe(false)
  })
})
