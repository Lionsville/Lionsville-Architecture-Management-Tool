// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Rectangles, and the cards as rectangles. */
import type { Dimensions, Edge, InternalNode, Node, Rect, XYPosition } from './types'

export const NOTHING: Rect = { x: 0, y: 0, width: 0, height: 0 }

/** The size a card goes by: one it was measured at, else the one it declares. */
export function sizeOf(node: Pick<Node, 'measured' | 'width' | 'height'>): Dimensions {
  return { width: node.measured?.width ?? node.width ?? 0, height: node.measured?.height ?? node.height ?? 0 }
}

export function rectOf(node: Pick<Node, 'position' | 'measured' | 'width' | 'height'>): Rect {
  return { x: node.position.x, y: node.position.y, ...sizeOf(node) }
}

export const centreOf = (rect: Rect): XYPosition => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })

export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

/** The rectangle round all of them, or nothing where there are none. */
export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined
  return rects.reduce(union)
}

/** Everything these cards cover; empty at the origin where there are none. */
export function getNodesBounds(nodes: readonly Node[]): Rect {
  return boundsOf(nodes.map(rectOf)) ?? { ...NOTHING }
}

export function grown(rect: Rect, by: { x: number; y: number }): Rect {
  return { x: rect.x - by.x, y: rect.y - by.y, width: rect.width + 2 * by.x, height: rect.height + 2 * by.y }
}

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
}

/** Whether they share any point, an edge included: a flat box over a level line still meets it. */
export function meets(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
}

export function holdsPoint(rect: Rect, at: XYPosition): boolean {
  return at.x >= rect.x && at.x <= rect.x + rect.width && at.y >= rect.y && at.y <= rect.y + rect.height
}

/** The bends a line was given, where its data says any. */
export function waypointsOf(edge: Pick<Edge, 'data'>): readonly XYPosition[] {
  const said = edge.data?.waypoints
  return Array.isArray(said) ? said as XYPosition[] : []
}

/** Everything a line may cover: its two cards and its bends. */
export function edgeBounds(edge: Edge, source: Rect, target: Rect): Rect {
  return waypointsOf(edge).reduce<Rect>((all, at) => union(all, { ...at, width: 0, height: 0 }), union(source, target))
}

/** The card under a point: the one drawn last of those highest. */
export function nodeAt<N extends InternalNode>(nodes: Iterable<N>, at: XYPosition): N | undefined {
  let found: N | undefined
  for (const node of nodes) {
    if (!holdsPoint(rectOf(node), at)) continue
    if (!found || (node.zIndex ?? 0) >= (found.zIndex ?? 0)) found = node
  }
  return found
}
