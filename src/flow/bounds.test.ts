// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { boundsOf, contains, edgeBounds, getNodesBounds, meets, nodeAt, rectOf } from './bounds'
import type { InternalNode, Node } from './types'

const card = (id: string, x: number, y: number, extra: Partial<Node> = {}): Node => ({ id, position: { x, y }, data: {}, width: 100, height: 50, ...extra })
const held = (node: Node): InternalNode => ({ ...node, measured: { width: node.width!, height: node.height! }, internals: { positionAbsolute: node.position, userNode: node } })

describe('the rectangle of a card', () => {
  it('is the size it declares, unless it was measured at another, and none where neither is known', () => {
    expect(rectOf(card('a', 1, 2))).toEqual({ x: 1, y: 2, width: 100, height: 50 })
    expect(rectOf(card('a', 1, 2, { measured: { width: 120 } }))).toEqual({ x: 1, y: 2, width: 120, height: 50 })
    expect(rectOf({ position: { x: 1, y: 2 } })).toEqual({ x: 1, y: 2, width: 0, height: 0 })
  })
})

describe('round several', () => {
  it('goes round all of them, wherever they are', () => {
    expect(getNodesBounds([card('a', -50, 0), card('b', 300, 400)])).toEqual({ x: -50, y: 0, width: 450, height: 450 })
  })

  it('is empty at the origin with none, or not there at all', () => {
    expect(getNodesBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 })
    expect(boundsOf([])).toBeUndefined()
  })

  it('takes in a line\'s bends', () => {
    const edge = { id: 'e', source: 'a', target: 'b', data: { waypoints: [{ x: 50, y: 900 }] } }
    expect(edgeBounds(edge, rectOf(card('a', 0, 0)), rectOf(card('b', 200, 0)))).toEqual({ x: 0, y: 0, width: 300, height: 900 })
    expect(edgeBounds({ ...edge, data: { waypoints: 'none' } }, rectOf(card('a', 0, 0)), rectOf(card('b', 200, 0))).height).toBe(50)
  })
})

describe('one against another', () => {
  const whole = { x: 0, y: 0, width: 100, height: 100 }

  it('holds what is wholly in it, its edges included', () => {
    expect(contains(whole, whole)).toBe(true)
    expect(contains(whole, { x: 60, y: 0, width: 41, height: 10 })).toBe(false)
  })

  it('meets what it touches, so a level line on its edge is not missed', () => {
    expect(meets(whole, { x: 100, y: 50, width: 40, height: 0 })).toBe(true)
    expect(meets(whole, { x: 101, y: 50, width: 40, height: 10 })).toBe(false)
  })
})

describe('the card under a point', () => {
  it('is the one drawn last, or the one lifted over it', () => {
    const boundary = held(card('boundary', 0, 0, { width: 500, height: 500 }))
    const inside = held(card('inside', 10, 10))
    expect(nodeAt([boundary, inside], { x: 20, y: 20 })?.id).toBe('inside')
    expect(nodeAt([boundary, inside], { x: 400, y: 400 })?.id).toBe('boundary')
    expect(nodeAt([{ ...boundary, zIndex: 1 }, inside], { x: 20, y: 20 })?.id).toBe('boundary')
    expect(nodeAt([boundary, inside], { x: 600, y: 20 })).toBeUndefined()
  })
})
