// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The shapes a line without bends of its own is drawn in. Each answers the path, and
 * where along it a label stands.
 */
import { OUTWARD } from './handles'
import { Position } from './types'
import type { XYPosition } from './types'

export type PathEnds = {
  sourceX: number
  sourceY: number
  sourcePosition?: Position
  targetX: number
  targetY: number
  targetPosition?: Position
}
export type LabelledPath = [path: string, labelX: number, labelY: number]

const halfway = (a: XYPosition, b: XYPosition): XYPosition => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const length = (a: XYPosition, b: XYPosition) => Math.hypot(b.x - a.x, b.y - a.y)

export function getStraightPath({ sourceX, sourceY, targetX, targetY }: PathEnds): LabelledPath {
  const { x, y } = halfway({ x: sourceX, y: sourceY }, { x: targetX, y: targetY })
  return [`M ${sourceX},${sourceY}L ${targetX},${targetY}`, x, y]
}

/** How far a curve holds the direction it leaves a side in: half the way there, and a little where the other end lies behind. */
function reach(ahead: number): number {
  return ahead >= 0 ? ahead / 2 : 6.25 * Math.sqrt(-ahead)
}

export function getBezierPath({ sourceX, sourceY, sourcePosition = Position.Bottom, targetX, targetY, targetPosition = Position.Top }: PathEnds): LabelledPath {
  const bend = (from: XYPosition, to: XYPosition, side: Position): XYPosition => {
    const out = OUTWARD[side]
    const far = reach((to.x - from.x) * out.x + (to.y - from.y) * out.y)
    return { x: from.x + out.x * far, y: from.y + out.y * far }
  }
  const source = { x: sourceX, y: sourceY }
  const target = { x: targetX, y: targetY }
  const a = bend(source, target, sourcePosition)
  const b = bend(target, source, targetPosition)
  const middle = (one: 'x' | 'y') => (source[one] + 3 * a[one] + 3 * b[one] + target[one]) / 8
  return [`M${sourceX},${sourceY} C${a.x},${a.y} ${b.x},${b.y} ${targetX},${targetY}`, middle('x'), middle('y')]
}

/** How far a stepped line goes straight out of a side before it may turn. */
const STUB = 20

/** Without the points a line runs straight on through, or stands still at. */
function simplified(points: readonly XYPosition[]): XYPosition[] {
  const kept: XYPosition[] = []
  for (const at of points) {
    const last = kept[kept.length - 1]
    if (last && last.x === at.x && last.y === at.y) continue
    const before = kept[kept.length - 2]
    const onward = before && last && (
      (before.x === last.x && last.x === at.x && (last.y - before.y) * (at.y - last.y) > 0)
      || (before.y === last.y && last.y === at.y && (last.x - before.x) * (at.x - last.x) > 0))
    if (onward) kept.pop()
    kept.push(at)
  }
  return kept
}

/** Whether a line turns back over itself anywhere. */
function doublesBack(points: readonly XYPosition[]): boolean {
  return points.some((at, i) => {
    const before = points[i - 1]
    const after = points[i + 1]
    if (!before || !after) return false
    return (at.x - before.x) * (after.x - at.x) + (at.y - before.y) * (after.y - at.y) < 0
      && (at.x - before.x) * (after.y - at.y) === (at.y - before.y) * (after.x - at.x)
  })
}

const lengthOf = (points: readonly XYPosition[]) => points.slice(1).reduce((sum, at, i) => sum + length(points[i], at), 0)

/**
 * The corners of a line that leaves and arrives square to its sides: of the ways round
 * between the two stubs, one that never doubles back, with the fewest corners, then the
 * shortest, then the one listed first — which turns halfway.
 */
export function stepPoints({ sourceX, sourceY, sourcePosition = Position.Bottom, targetX, targetY, targetPosition = Position.Top }: PathEnds): XYPosition[] {
  const source = { x: sourceX, y: sourceY }
  const target = { x: targetX, y: targetY }
  const out = OUTWARD[sourcePosition]
  const into = OUTWARD[targetPosition]
  const a = { x: sourceX + out.x * STUB, y: sourceY + out.y * STUB }
  const b = { x: targetX + into.x * STUB, y: targetY + into.y * STUB }
  const mid = halfway(source, target)
  // Halfway, past either end, or — where the two are in line — aside from both.
  const places = (one: 'x' | 'y') => [mid[one], Math.max(a[one], b[one]), Math.min(a[one], b[one]), Math.max(a[one], b[one]) + STUB]
  const across: XYPosition[][] = places('x').map((x) => [{ x, y: a.y }, { x, y: b.y }])
  const down: XYPosition[][] = places('y').map((y) => [{ x: a.x, y }, { x: b.x, y }])
  const ways = out.x !== 0 ? [...across, ...down] : [...down, ...across]
  const facing = out.x === -into.x && out.y === -into.y && (b.x - a.x) * out.x + (b.y - a.y) * out.y >= 0
  // Two sides that face each other with room between turn in the middle, always.
  if (facing) return simplified([source, ...ways[0], target])
  let best: XYPosition[] | undefined
  let least = Infinity
  for (const way of ways) {
    const points = simplified([source, a, ...way, b, target])
    const cost = (doublesBack(points) ? 1e9 : 0) + points.length * 1e6 + lengthOf(points)
    if (cost < least - 1e-6) { best = points; least = cost }
  }
  return best ?? [source, target]
}

/** Where the label of a stepped line stands: on the middle leg where there is one, else on the longest. */
function stepLabel(points: readonly XYPosition[]): XYPosition {
  if (points.length % 2 === 0) return halfway(points[points.length / 2 - 1], points[points.length / 2])
  let at = 0
  for (let i = 1; i < points.length - 1; i += 1) if (length(points[i], points[i + 1]) > length(points[at], points[at + 1])) at = i
  return points.length > 1 ? halfway(points[at], points[at + 1]) : points[0]
}

export function getSmoothStepPath({ borderRadius = 5, ...ends }: PathEnds & { borderRadius?: number }): LabelledPath {
  const points = stepPoints(ends)
  let path = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length - 1; i += 1) {
    const [before, at, after] = [points[i - 1], points[i], points[i + 1]]
    const radius = Math.min(length(before, at) / 2, length(at, after) / 2, borderRadius)
    if (radius <= 0) { path += `L${at.x} ${at.y}`; continue }
    const from = towards(at, before, radius)
    const to = towards(at, after, radius)
    path += `L${from.x} ${from.y}Q${at.x} ${at.y} ${to.x} ${to.y}`
  }
  const last = points[points.length - 1]
  const label = stepLabel(points)
  return [`${path}L${last.x} ${last.y}`, label.x, label.y]
}

function towards(from: XYPosition, to: XYPosition, by: number): XYPosition {
  const whole = length(from, to)
  return whole === 0 ? from : { x: from.x + ((to.x - from.x) * by) / whole, y: from.y + ((to.y - from.y) * by) / whole }
}

export type PathEnd = { at: XYPosition; /** Along the line, away from this end, of length 1. */ along: XYPosition }

/**
 * Where a drawn path starts and ends and which way it goes from each, read off the path
 * itself: whoever draws a line decides where it meets a card, and its ends are taken hold
 * of there. For paths of absolute points (M, L, C, Q), which is every line drawn here.
 */
export function pathEnds(path: string): { start: PathEnd; end: PathEnd } | undefined {
  if (/[HVAShvasmlcqt]/u.test(path)) return undefined
  const numbers = (path.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/giu) ?? []).map(Number)
  if (numbers.length < 4 || numbers.length % 2 !== 0) return undefined
  const points: XYPosition[] = []
  for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] })
  const heading = (from: XYPosition, rest: readonly XYPosition[]): PathEnd => {
    const next = rest.find((at) => length(from, at) > 1e-6)
    const unit = next ? towards({ x: 0, y: 0 }, { x: next.x - from.x, y: next.y - from.y }, 1) : { x: 0, y: 0 }
    return { at: from, along: unit }
  }
  const back = [...points].reverse()
  return { start: heading(points[0], points.slice(1)), end: heading(back[0], back.slice(1)) }
}
