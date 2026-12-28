// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { getBezierPath, getSmoothStepPath, getStraightPath, pathEnds, stepPoints } from './paths'
import type { Position, XYPosition } from './types'

const step = (source: [number, number, Position], target: [number, number, Position]) => ({
  sourceX: source[0], sourceY: source[1], sourcePosition: source[2], targetX: target[0], targetY: target[1], targetPosition: target[2],
})
const SIDES: Position[] = ['top', 'right', 'bottom', 'left']
const OUT = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const
const heading = (a: XYPosition, b: XYPosition) => [Math.sign(b.x - a.x), Math.sign(b.y - a.y)]

describe('a stepped line', () => {
  it('turns halfway between two sides that face each other', () => {
    expect(stepPoints(step([0, 0, 'right'], [100, 40, 'left']))).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40 }])
    expect(stepPoints(step([0, 0, 'bottom'], [40, 100, 'top']))[1]).toEqual({ x: 0, y: 50 })
  })

  it('is one straight line where the two are level', () => {
    expect(stepPoints(step([0, 10, 'right'], [100, 10, 'left']))).toHaveLength(2)
  })

  it('turns once round a corner', () => {
    expect(stepPoints(step([0, 0, 'right'], [100, 100, 'top']))).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])
  })

  it('goes level or upright, leaves and arrives square to its sides, and never back over itself, from any side to any', () => {
    for (const from of SIDES) for (const to of SIDES) for (const [x, y] of [[200, 90], [-200, 90], [200, -90], [-5, -150], [0, 200], [15, 3]]) {
      const points = stepPoints(step([0, 0, from], [x, y, to]))
      const said = `${from} to ${to} at ${x},${y}`
      points.slice(1).forEach((at, i) => expect(at.x === points[i].x || at.y === points[i].y, said).toBe(true))
      expect(heading(points[0], points[1]), said).toEqual([...OUT[from]])
      expect(heading(points[points.length - 1], points[points.length - 2]), said).toEqual([...OUT[to]])
      for (let i = 2; i < points.length; i += 1) {
        const [before, now] = [heading(points[i - 2], points[i - 1]), heading(points[i - 1], points[i])]
        expect(before[0] * now[0] + before[1] * now[1], said).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('has its label on the leg in the middle', () => {
    const [path, x, y] = getSmoothStepPath({ ...step([0, 0, 'right'], [100, 40, 'left']), borderRadius: 8 })
    expect([x, y]).toEqual([50, 20])
    expect(path).toBe('M0 0L42 0Q50 0 50 8L50 32Q50 40 58 40L100 40')
  })

  it('has square corners where it is asked for none rounded, and rounds no more than a leg has room for', () => {
    expect(getSmoothStepPath({ ...step([0, 0, 'right'], [100, 40, 'left']), borderRadius: 0 })[0]).toBe('M0 0L50 0L50 40L100 40')
    expect(getSmoothStepPath({ ...step([0, 0, 'right'], [100, 6, 'left']), borderRadius: 8 })[0]).toContain('Q50 0 50 3')
  })
})

describe('the others', () => {
  it('goes straight, with its label halfway', () => {
    expect(getStraightPath(step([0, 0, 'right'], [100, 40, 'left']))).toEqual(['M 0,0L 100,40', 50, 20])
  })

  it('curves out of one side and into the other, and round when the other lies behind', () => {
    expect(getBezierPath(step([0, 0, 'right'], [100, 40, 'left']))).toEqual(['M0,0 C50,0 50,40 100,40', 50, 20])
    expect(getBezierPath(step([0, 0, 'right'], [-64, 0, 'left']))[0]).toBe('M0,0 C50,0 -114,0 -64,0')
  })
})

describe('the ends of a drawn line', () => {
  it('are read off the path, with the way it goes from each', () => {
    expect(pathEnds('M0 0L42 0Q50 0 50 8L50 40')).toEqual({ start: { at: { x: 0, y: 0 }, along: { x: 1, y: 0 } }, end: { at: { x: 50, y: 40 }, along: { x: 0, y: -1 } } })
    expect(pathEnds('M 1e1,-.5 L 10,20')?.start).toEqual({ at: { x: 10, y: -0.5 }, along: { x: 0, y: 1 } })
  })

  it('go nowhere from a line of no length, and are not guessed from a path of another kind', () => {
    expect(pathEnds('M5 5L5 5')?.start.along).toEqual({ x: 0, y: 0 })
    expect(pathEnds('M0 0h40')).toBeUndefined()
    expect(pathEnds('')).toBeUndefined()
  })
})
