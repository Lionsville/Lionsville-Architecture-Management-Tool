// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { applyEdgeChanges, applyNodeChanges, selectionChanges } from './changes'
import type { Edge, Node } from './types'

const cards: Node[] = [{ id: 'a', position: { x: 0, y: 0 }, data: {} }, { id: 'b', position: { x: 9, y: 9 }, data: {}, selected: true }]
const lines: Edge[] = [{ id: 'e', source: 'a', target: 'b' }]

describe('what a gesture did, applied', () => {
  it('moves one card and leaves the other the object it was', () => {
    const next = applyNodeChanges([{ type: 'position', id: 'a', position: { x: 5, y: 6 }, dragging: true }], cards)
    expect(next[0]).toMatchObject({ position: { x: 5, y: 6 }, dragging: true })
    expect(next[1]).toBe(cards[1])
  })

  it('answers the same list where nothing came of it', () => {
    expect(applyNodeChanges([], cards)).toBe(cards)
    expect(applyNodeChanges([{ type: 'select', id: 'b', selected: true }, { type: 'select', id: 'a', selected: false }], cards)).toBe(cards)
    expect(applyNodeChanges([{ type: 'select', id: 'gone', selected: true }], cards)).toBe(cards)
  })

  it('sizes a card in what it declares, and takes one away', () => {
    const next = applyNodeChanges([{ type: 'dimensions', id: 'a', dimensions: { width: 40, height: 30 }, resizing: true }, { type: 'remove', id: 'b' }], cards)
    expect(next).toEqual([{ ...cards[0], width: 40, height: 30, measured: { width: 40, height: 30 }, resizing: true }])
  })

  it('selects a line, and takes one away', () => {
    expect(applyEdgeChanges([{ type: 'select', id: 'e', selected: true }], lines)[0].selected).toBe(true)
    expect(applyEdgeChanges([{ type: 'remove', id: 'e' }], lines)).toEqual([])
  })

  it('says only what has to change for a selection', () => {
    expect(selectionChanges(cards, new Set(['a']))).toEqual([{ type: 'select', id: 'a', selected: true }, { type: 'select', id: 'b', selected: false }])
    expect(selectionChanges(cards, new Set(['b']))).toEqual([])
  })
})
