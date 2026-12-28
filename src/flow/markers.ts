// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** One definition per arrowhead that looks different, shared by every line that ends in it. */
import type { Edge, EdgeMarker } from './types'

export const HEAD_SIZE = 12.5

/** A name for a head that is the same for the same head, and safe in a `url()`. */
export function markerId(canvas: string, marker: EdgeMarker): string {
  const said = [marker.type, marker.color ?? 'none', marker.width ?? HEAD_SIZE, marker.height ?? HEAD_SIZE].join('-')
  return `${canvas}-${said.replace(/[^\w-]/gu, '_')}`
}

/** Every head these lines wear, once. */
export function markersOf(canvas: string, edges: readonly Edge[]): Map<string, EdgeMarker> {
  const found = new Map<string, EdgeMarker>()
  for (const edge of edges) {
    for (const marker of [edge.markerStart, edge.markerEnd]) if (marker) found.set(markerId(canvas, marker), marker)
  }
  return found
}
