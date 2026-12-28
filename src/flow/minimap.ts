// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The map of the board, as sums.
 *
 * The map is of the board and of nothing else: its scale comes from what is on the
 * board and never from where the window stands, so panning moves the frame over a map
 * that holds still. All of this file is that one promise, and `minimap.test.ts` holds it.
 */
import { boundsOf, grown, NOTHING } from './bounds'
import { clamp, shownRect } from './viewport'
import type { Dimensions, Rect, Transform, Viewport, XYPosition } from './types'

/** The most room the map takes, and the least it is any use at. */
export const LARGEST: Dimensions = { width: 240, height: 180 }
export const SMALLEST: Dimensions = { width: 120, height: 60 }
/** On screen: a frame smaller than this could not be seen, nor taken hold of. */
export const SMALLEST_FRAME = 12
/** Room round the board, as a share of its longer side. */
const EDGE = 0.04

export type BoardMap = Dimensions & {
  /** Map pixels per unit of the board. */
  scale: number
  /** Where the board's origin is on the map. */
  x: number
  y: number
}

/** What the map shows: the cards, and the sheet they stand on where the board has one. */
export function mappedBounds(rects: readonly Rect[], extent?: Rect): Rect {
  const all = boundsOf(extent ? [...rects, extent] : rects) ?? NOTHING
  const room = Math.max(all.width, all.height, 1) * EDGE
  return grown(all, { x: room, y: room })
}

/** The map's box in the board's own proportions, and how the board lies in it. A board very tall or very wide is centred in the least box. */
export function mapOf(bounds: Rect): BoardMap {
  const scale = Math.min(LARGEST.width / bounds.width, LARGEST.height / bounds.height)
  const width = Math.max(SMALLEST.width, Math.round(bounds.width * scale))
  const height = Math.max(SMALLEST.height, Math.round(bounds.height * scale))
  return {
    width, height, scale,
    x: (width - bounds.width * scale) / 2 - bounds.x * scale,
    y: (height - bounds.height * scale) / 2 - bounds.y * scale,
  }
}

export const onMap = (rect: Rect, map: BoardMap): Rect => ({
  x: rect.x * map.scale + map.x, y: rect.y * map.scale + map.y, width: rect.width * map.scale, height: rect.height * map.scale,
})

export const fromMap = (at: XYPosition, map: BoardMap): XYPosition => ({ x: (at.x - map.x) / map.scale, y: (at.y - map.y) / map.scale })

/** One axis of the frame: what is in view of the map, never under the least, and never off it. */
function along(from: number, size: number, whole: number): [number, number] {
  const start = clamp(from, 0, whole)
  const end = clamp(from + size, 0, whole)
  if (end - start >= SMALLEST_FRAME) return [start, end - start]
  return [clamp((start + end - SMALLEST_FRAME) / 2, 0, whole - SMALLEST_FRAME), SMALLEST_FRAME]
}

/** The frame round what the window shows, on the map. A window wholly off the board has its frame at the map's edge, on that side. */
export function frameOn(map: BoardMap, transform: Transform, pane: Dimensions): Rect {
  const seen = onMap(shownRect(transform, pane), map)
  const [x, width] = along(seen.x, seen.width, map.width)
  const [y, height] = along(seen.y, seen.height, map.height)
  return { x, y, width, height }
}

/** Where the board stands after the frame is dragged this far over the map: the frame stays under the pointer. */
export function draggedFrame(start: Viewport, by: XYPosition, map: BoardMap): Viewport {
  const ratio = start.zoom / map.scale
  return { x: start.x - by.x * ratio, y: start.y - by.y * ratio, zoom: start.zoom }
}
