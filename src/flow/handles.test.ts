// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { facingSides, landingAt, reachAt, sidePoint } from './handles'
import type { HandleSpec } from './handles'
import type { InternalNode } from './types'

const card = (id: string, x: number, y: number, width = 100, height = 60): InternalNode => ({
  id, position: { x, y }, data: {}, width, height, measured: { width, height },
  internals: { positionAbsolute: { x, y }, userNode: { id, position: { x, y }, data: {} } },
})
const four = (nodeId: string): HandleSpec[] => (['top', 'right', 'bottom', 'left'] as const).flatMap((position) => (['source', 'target'] as const)
  .map((type) => ({ nodeId, id: `${position}-${type}`, type, position, accepts: true })))

const nodes = new Map([card('a', 0, 0), card('b', 300, 0)].map((one) => [one.id, one]))
const handles = [...four('a'), ...four('b')]
const from = { nodeId: 'a', type: 'source' as const }

describe('a side', () => {
  it('has its handle in the middle', () => {
    const rect = { x: 10, y: 20, width: 100, height: 60 }
    expect(sidePoint(rect, 'top')).toEqual({ x: 60, y: 20 })
    expect(sidePoint(rect, 'right')).toEqual({ x: 110, y: 50 })
    expect(sidePoint(rect, 'bottom')).toEqual({ x: 60, y: 80 })
    expect(sidePoint(rect, 'left')).toEqual({ x: 10, y: 50 })
  })

  it('is the one two cards turn to each other, by the gap and not the middles', () => {
    const wide = { x: 0, y: 0, width: 600, height: 50 }
    expect(facingSides(wide, { x: 500, y: 100, width: 100, height: 50 })).toEqual({ source: 'bottom', target: 'top' })
    expect(facingSides(wide, { x: 700, y: 20, width: 100, height: 50 })).toEqual({ source: 'right', target: 'left' })
    expect(facingSides(wide, { x: -300, y: 20, width: 100, height: 50 })).toEqual({ source: 'left', target: 'right' })
    expect(facingSides(wide, { x: 200, y: -200, width: 100, height: 50 })).toEqual({ source: 'top', target: 'bottom' })
  })
})

describe('where a line in hand would land', () => {
  it('is the nearest handle in reach that takes the other end', () => {
    expect(landingAt({ x: 280, y: 25 }, nodes, handles, from, 60)?.handle).toMatchObject({ nodeId: 'b', id: 'left-target', x: 300, y: 30 })
    expect(landingAt({ x: 350, y: 10 }, nodes, handles, from, 60)?.handle?.id).toBe('top-target')
    expect(landingAt({ x: 280, y: 25 }, nodes, handles, { nodeId: 'a', type: 'target' }, 60)?.handle?.id).toBe('left-source')
  })

  it('is nowhere on open board', () => {
    expect(landingAt({ x: 200, y: 400 }, nodes, handles, from, 60)).toBeUndefined()
  })

  it('is the card, with no handle, in the middle of a large one', () => {
    const large = new Map([...nodes, ['c', card('c', 0, 500, 900, 900)]])
    expect(landingAt({ x: 450, y: 950 }, large, [...handles, ...four('c')], from, 60)).toEqual({ node: large.get('c') })
  })

  it('is never the card it came from, which is still said to be the one there', () => {
    expect(landingAt({ x: 104, y: 33 }, nodes, handles, from, 60)).toEqual({ node: nodes.get('a') })
    expect(landingAt({ x: 50, y: 30 }, nodes, handles, from, 10)).toEqual({ node: nodes.get('a') })
  })

  it('passes over a handle that takes nothing, or whose card has gone', () => {
    const shut = four('b').map((one) => ({ ...one, accepts: false }))
    expect(landingAt({ x: 290, y: 30 }, nodes, [...shut, ...four('gone')], from, 60)).toBeUndefined()
  })

  it('reaches further on the board far off, and never less than was said', () => {
    expect(reachAt(60, 1)).toBe(60)
    expect(reachAt(60, 3)).toBe(60)
    expect(reachAt(60, 0.75)).toBe(80)
    expect(reachAt(60, 0.02)).toBe(120)
  })
})
