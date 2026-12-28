// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Where a card's handles are and which one a line in hand would land on: from the card's rectangle and the side, never measured. */
import { centreOf, nodeAt, rectOf } from './bounds'
import { Position } from './types'
import type { Handle, HandleType, InternalNode, Rect, XYPosition } from './types'

/** A handle as its card says it, before it has a place. */
export type HandleSpec = {
  nodeId: string
  id: string | null
  type: HandleType
  position: Position
  /** Whether a line may end here. */
  accepts: boolean
  /** Its element, to mark while a line is in hand. */
  element?: Element
}

export const OPPOSITE: Record<Position, Position> = {
  [Position.Top]: Position.Bottom,
  [Position.Right]: Position.Left,
  [Position.Bottom]: Position.Top,
  [Position.Left]: Position.Right,
}

/** Which way is out of a card, per side. */
export const OUTWARD: Record<Position, XYPosition> = {
  [Position.Top]: { x: 0, y: -1 },
  [Position.Right]: { x: 1, y: 0 },
  [Position.Bottom]: { x: 0, y: 1 },
  [Position.Left]: { x: -1, y: 0 },
}

/** The middle of a side. */
export function sidePoint(rect: Rect, side: Position): XYPosition {
  const { x, y } = centreOf(rect)
  const out = OUTWARD[side]
  return { x: x + (out.x * rect.width) / 2, y: y + (out.y * rect.height) / 2 }
}

export function placed(spec: HandleSpec, node: InternalNode): Handle {
  return { nodeId: spec.nodeId, id: spec.id, type: spec.type, position: spec.position, ...sidePoint(rectOf(node), spec.position) }
}

/** The sides two cards turn to each other. */
export function facingSides(source: Rect, target: Rect): { source: Position; target: Position } {
  const from = centreOf(source)
  const to = centreOf(target)
  const gapX = Math.abs(to.x - from.x) - (source.width + target.width) / 2
  const gapY = Math.abs(to.y - from.y) - (source.height + target.height) / 2
  const side = gapX >= gapY
    ? (to.x >= from.x ? Position.Right : Position.Left)
    : (to.y >= from.y ? Position.Bottom : Position.Top)
  return { source: side, target: OPPOSITE[side] }
}

const distance = (a: XYPosition, b: XYPosition) => Math.hypot(a.x - b.x, a.y - b.y)

export type Landing = { node: InternalNode; spec?: HandleSpec; handle?: Handle }

/**
 * Where a line in hand would land: at the handle nearest the pointer within `radius`, in
 * the board's units. With none that near it is on the card under the pointer, if any, and
 * no handle: what a release there means is the caller's to say. The card the line comes
 * from is answered with no handle either, since nothing lands on it.
 */
export function landingAt(
  at: XYPosition,
  nodes: ReadonlyMap<string, InternalNode>,
  handles: Iterable<HandleSpec>,
  from: { nodeId: string; type: HandleType },
  radius: number,
): Landing | undefined {
  const wanted: HandleType = from.type === 'source' ? 'target' : 'source'
  let best: Landing | undefined
  let nearest = radius
  for (const spec of handles) {
    if (spec.type !== wanted || !spec.accepts) continue
    const node = nodes.get(spec.nodeId)
    if (!node) continue
    const handle = placed(spec, node)
    const away = distance(at, handle)
    if (away > nearest) continue
    nearest = away
    best = { node, spec, handle }
  }
  if (best) return best.node.id === from.nodeId ? { node: best.node } : best
  const under = nodeAt(nodes.values(), at)
  return under && { node: under }
}

/**
 * How far a line in hand reaches for a handle, in the board's units: the radius as said,
 * and up to twice that where the board is small on screen, so that a card far off is no
 * harder to hit and still leaves open board between two of them.
 */
export function reachAt(radius: number, zoom: number): number {
  return radius / Math.min(1, Math.max(zoom, 0.5))
}
