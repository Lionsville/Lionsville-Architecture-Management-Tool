// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The few shapes the screen and the exported picture draw alike. */
import type { Point } from '../../model/types'

/** Two boxes, one behind the other: there is a view under this one. */
export const OPENS_MARK = 'M3 0H8V5M0 3H5V8H0Z'

/** An arrowhead with its point at the origin, pointing right. */
export const ARROW_HEAD = 'M0 0L-10 -5L-10 5Z'

/** Where a head goes, and which way it points, from the last two points of a leg. */
export function headAt(from: Point, to: Point): Point & { angle: number } {
  return { x: to.x, y: to.y, angle: (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI }
}

/** A route of level and upright legs, its corners eased. */
export function arrowPath(points: readonly Point[], radius = 8): string {
  const [first, ...rest] = points
  let d = `M${first.x} ${first.y}`
  rest.forEach((point, at) => {
    const next = rest[at + 1]
    if (!next) { d += `L${point.x} ${point.y}`; return }
    const before = points[at]
    const toward = (from: Point, to: Point) => {
      const far = Math.hypot(to.x - from.x, to.y - from.y)
      const step = Math.min(radius, far / 2)
      return far === 0 ? from : { x: from.x + ((to.x - from.x) / far) * step, y: from.y + ((to.y - from.y) / far) * step }
    }
    const [enter, leave] = [toward(point, before), toward(point, next)]
    d += `L${enter.x} ${enter.y}Q${point.x} ${point.y} ${leave.x} ${leave.y}`
  })
  return d
}
