// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { BUDGET, measure } from '../../model/testing/measure'
import { arrange } from '.'
import { madeUp } from './testing/madeUp'

/**
 * What placing a board costs. It runs on the thread the window is drawn on and
 * nothing calls it off, so these numbers are why no worker is needed, and why a
 * Tidy refuses a board only past `MAX_TIDY_NODES`.
 */
describe('placing a board', () => {
  const place = (name: string, boxes: number, links: number, clusters: number, runs = 5) => {
    const input = madeUp(boxes, links, clusters)
    return measure(`arrange: ${name}`, () => { arrange(input, { direction: 'either', gap: 36 }) }, { runs, warmup: 2 })
  }

  it('is not noticed for a board of forty-five', () => {
    expect(place('45 boxes, 70 links', 45, 70, 0)).toBeLessThan(BUDGET.arrange)
    expect(place('45 boxes in 8 groups', 45, 70, 8)).toBeLessThan(BUDGET.arrange)
  })

  it('is a moment for one of hundreds', () => {
    place('150 boxes, 230 links', 150, 230, 0)
    place('150 boxes in 14 groups', 150, 230, 14)
    expect(place('400 boxes, 620 links', 400, 620, 0, 3)).toBeLessThan(BUDGET.arrangeLarge)
    expect(place('400 boxes in 30 groups', 400, 620, 30, 3)).toBeLessThan(BUDGET.arrangeLarge)
  })

  it('is still a wait and not a freeze for the largest a Tidy takes', () => {
    place('1500 boxes in 60 groups', 1500, 2400, 60, 1)
  })
}, 120_000)
