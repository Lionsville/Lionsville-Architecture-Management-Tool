// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { closeUpOn, farFrom, landingOn } from './depths'

const pane = { width: 1200, height: 800 }
const card = { id: 'a', rect: { x: 100, y: 100, width: 200, height: 130 } }
/** The viewport with the card's middle in the pane's. */
const over = (zoom: number) => ({ zoom, x: 600 - 200 * zoom, y: 400 - 165 * zoom })

describe('close on a card', () => {
  it('is told once the card in the middle takes a good part of the pane', () => {
    expect(closeUpOn([card], over(1), pane)).toBeUndefined()
    expect(closeUpOn([card], over(2.2), pane)).toBe(card)
    // Zoomed in on what stands beside it.
    expect(closeUpOn([card], { ...over(2.2), x: 900 }, pane)).toBeUndefined()
  })

  it('is told on a pane so large that no card fills it, and never on one with no size', () => {
    expect(closeUpOn([card], { zoom: 2, x: 2500 - 400, y: 1500 - 330 }, { width: 5000, height: 3000 })).toBe(card)
    expect(closeUpOn([card], over(3), { width: 0, height: 0 })).toBeUndefined()
  })
})

describe('far out of an inner view', () => {
  it('is told when all of it is small both ways', () => {
    const bounds = { x: 0, y: 0, width: 2000, height: 500 }
    expect(farFrom(bounds, { x: 0, y: 0, zoom: 0.5 }, pane)).toBe(false)
    expect(farFrom(bounds, { x: 0, y: 0, zoom: 0.2 }, pane)).toBe(true)
    expect(farFrom(undefined, { x: 0, y: 0, zoom: 0.1 }, pane)).toBe(false)
  })

  it('stands on the card it came out of, with room round it, and does not offer to go straight back in', () => {
    const at = landingOn(card.rect, pane)
    expect(200 * at.zoom + at.x).toBeCloseTo(600)
    expect(165 * at.zoom + at.y).toBeCloseTo(400)
    expect(closeUpOn([card], at, pane)).toBeUndefined()
  })
})
