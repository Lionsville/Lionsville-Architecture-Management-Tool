// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** A card made larger or smaller by one of its sides or corners. */
import { clamp } from './viewport'
import type { Rect, XYPosition } from './types'

export type ResizeSide = 'top' | 'right' | 'bottom' | 'left'
export type ResizeLimits = { minWidth: number; minHeight: number; maxWidth: number; maxHeight: number }

/**
 * The rectangle with these sides moved by `by`, held to its limits: a side that has
 * reached one stops there, and the side across from it never moves.
 */
export function resized(rect: Rect, sides: readonly ResizeSide[], by: XYPosition, limits: ResizeLimits): Rect {
  const next = { ...rect }
  const wide = (width: number) => clamp(width, limits.minWidth, limits.maxWidth)
  const high = (height: number) => clamp(height, limits.minHeight, limits.maxHeight)
  if (sides.includes('right')) next.width = wide(rect.width + by.x)
  if (sides.includes('bottom')) next.height = high(rect.height + by.y)
  if (sides.includes('left')) {
    next.width = wide(rect.width - by.x)
    next.x = rect.x + rect.width - next.width
  }
  if (sides.includes('top')) {
    next.height = high(rect.height - by.y)
    next.y = rect.y + rect.height - next.height
  }
  return next
}

/** A point put on the nearest place of a grid. */
export function snapped(at: XYPosition, [across, down]: readonly [number, number]): XYPosition {
  // Adding 0 keeps a place just left of the origin from being −0.
  return { x: across * Math.round(at.x / across) + 0, y: down * Math.round(at.y / down) + 0 }
}
