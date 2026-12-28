// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { lineJumps, pathWithJumps } from './lineJumps'
import { routeLines, type RouterInput, type RouterNode } from './router'
import { drawn, scatter } from './router/testing/boards'
import { placedNodes, placementSize } from '../model/placement'
import { nodeFigure } from '../model/kinds'
import { BUDGET, measure } from '../model/testing/measure'
import { syntheticModel } from '../model/testing/synthetic'

/**
 * What routing a board costs, against a budget per size.
 *
 * The boards are strewn boxes with lines mostly between near ones, which is what a
 * drawn landscape is like. The generated landscapes at the end are not: their lines
 * run between any two boxes at all, thousands of px and hundreds of crossings each,
 * and they are here for the bound. A pass stops looking for better at its work limit
 * and still has a way for every line.
 */

const board = (boxes: number, lines: number) => scatter({ seed: 7, boxes, lines })

describe('routing a board', () => {
  it.each([
    [45, 60, BUDGET.routeBoard, 9],
    [150, 300, BUDGET.routeLargeBoard, 5],
    [400, 1000, BUDGET.routeHugeBoard, 3],
  ])('%i boxes and %i lines, within budget', (boxes, lines, budget, runs) => {
    const input = board(boxes, lines)
    expect(routeLines(input).routes.size).toBe(lines)
    expect(measure(`routing: ${lines} lines, ${boxes} boxes`, () => { routeLines(input) }, { runs })).toBeLessThan(budget)
  })

  // Not held to anything: the table on `MAX_CONNECTIONS_FOR_DRAG_PREVIEW` is read off these.
  it.each([[80, 120], [110, 200], [130, 250]])('%i boxes and %i lines, for the drag preview', (boxes, lines) => {
    const input = board(boxes, lines)
    measure(`routing: ${lines} lines, ${boxes} boxes`, () => { routeLines(input) }, { runs: 5 })
  })

  it('finds and draws the hops of a thousand lines', () => {
    const input = board(400, 1000)
    const lines = drawn(input, routeLines(input).routes).map(({ line, points }) => ({ id: line.id, points }))
    expect(measure('hops: 1,000 lines', () => { lineJumps(lines) })).toBeLessThan(BUDGET.lineJumps)
    const jumps = lineJumps(lines)
    measure('hops: 1,000 paths written', () => { for (const { id, points } of lines) pathWithJumps(points, 8, jumps.get(id)) })
  })
})

describe('routing a generated landscape', () => {
  it.each(['small', 'large'] as const)('has a way for every line of the %s one', (size) => {
    const input = landscape(size)
    let answer = routeLines({ nodes: [], groups: [], connections: [] })
    measure(`routing: the ${size} landscape, ${input.connections.length} lines, ${input.nodes.length} boxes`, () => { answer = routeLines(input) }, { runs: 1, warmup: 0 })
    expect(answer.routes.size).toBe(input.connections.length)
    expect(answer.skipped).toEqual([])
  })
})

function landscape(size: 'small' | 'large'): RouterInput {
  const model = syntheticModel(size)
  const view = model.diagrams[0]
  const byId = new Map(model.elements.map((e) => [e.id, e] as const))
  const nodes: RouterNode[] = placedNodes(view).flatMap((placement) => {
    const element = byId.get(placement.id)
    if (!element) return []
    const { width, height } = placementSize(nodeFigure(element, placement.zone), placement)
    return [{ id: placement.id, rect: { x: placement.x, y: placement.y, width, height }, group: placement.group }]
  })
  const placed = new Set(nodes.map((n) => n.id))
  return {
    nodes,
    groups: view.geometry?.groups ?? [],
    connections: model.relations.filter((c) => placed.has(c.sourceId) && placed.has(c.targetId)),
  }
}
