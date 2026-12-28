// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The window over the board, as sums: where a point is, what a wheel does, what
 * frames a rectangle, and what lies between two places on the way.
 */
import { grown, contains } from './bounds'
import type { Dimensions, Rect, Transform, Viewport, XYPosition } from './types'

export const viewportOf = ([x, y, zoom]: Transform): Viewport => ({ x, y, zoom })
export const transformOf = ({ x, y, zoom }: Viewport): Transform => [x, y, zoom]
/** What the one element that moves is told. */
export const cssTransform = ([x, y, zoom]: Transform): string => `translate(${x}px, ${y}px) scale(${zoom})`

/** From the pane's own pixels to the board, and back. */
export const toBoard = (at: XYPosition, [x, y, zoom]: Transform): XYPosition => ({ x: (at.x - x) / zoom, y: (at.y - y) / zoom })
export const toPane = (at: XYPosition, [x, y, zoom]: Transform): XYPosition => ({ x: at.x * zoom + x, y: at.y * zoom + y })

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The board at another zoom, with the point under `at` (in the pane's pixels) still under it. */
export function zoomedAbout([x, y, zoom]: Transform, at: XYPosition, to: number): Transform {
  const ratio = to / zoom
  return [at.x - (at.x - x) * ratio, at.y - (at.y - y) * ratio, to]
}

/** The part of the board a pane of this size shows. */
export function shownRect([x, y, zoom]: Transform, { width, height }: Dimensions): Rect {
  return { x: -x / zoom, y: -y / zoom, width: width / zoom, height: height / zoom }
}

/** The viewport with this point of the board in the middle of the pane. */
export function centredOn(at: XYPosition, { width, height }: Dimensions, zoom: number): Viewport {
  return { x: width / 2 - at.x * zoom, y: height / 2 - at.y * zoom, zoom }
}

/** The viewport that shows all of a rectangle in the middle of the pane, with `padding` of its size round it. */
export function framing(rect: Rect, pane: Dimensions, range: { minZoom: number; maxZoom: number }, padding = 0.1): Viewport | undefined {
  if (!(pane.width > 0) || !(pane.height > 0)) return undefined
  const across = pane.width / (Math.max(rect.width, 1) * (1 + padding))
  const down = pane.height / (Math.max(rect.height, 1) * (1 + padding))
  const zoom = clamp(Math.min(across, down), range.minZoom, range.maxZoom)
  return centredOn({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, pane, zoom)
}

/** A wheel's lines and pages as pixels. */
const wheelUnit = (deltaMode: number): number => (deltaMode === 1 ? 20 : deltaMode === 2 ? 400 : 1)
/** How much of the wheel's travel the board follows. */
const PAN_SHARE = 0.5

type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>

/** How far a wheel moves the board. Shift turns a wheel that only goes up and down on its side. */
export function wheelPan({ deltaX, deltaY, deltaMode, shiftKey }: Wheel): XYPosition {
  const unit = wheelUnit(deltaMode) * PAN_SHARE
  const aside = shiftKey && deltaX === 0
  // Adding 0 keeps a still axis from answering −0.
  return { x: -(aside ? deltaY : deltaX) * unit + 0, y: -(aside ? 0 : deltaY) * unit + 0 }
}

/**
 * How much a wheel zooms by. A pinch comes as many small steps and follows the
 * fingers; a mouse's notch comes as one large one and moves a tenth.
 */
export function wheelZoom({ deltaY, deltaMode }: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  if (deltaY === 0) return 1
  if (deltaMode !== 0 || Math.abs(deltaY) >= 50) return deltaY < 0 ? 1.1 : 1 / 1.1
  return Math.exp(-deltaY * 0.01)
}

const eased = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)

/**
 * Where the board stands `t` of the way (0 to 1) from one place to another.
 *
 * The zoom goes by equal ratios, and the board moves with it, so the one point that
 * stands still between the two places stands still all the way: zooming to 100% in
 * steps never drifts. With no change of zoom it is a plain slide.
 */
export function between(from: Transform, to: Transform, t: number): Transform {
  if (t >= 1) return to
  const e = eased(clamp(t, 0, 1))
  const zoom = from[2] * (to[2] / from[2]) ** e
  const span = to[2] - from[2]
  const share = Math.abs(span) < 1e-6 * from[2] ? e : (zoom - from[2]) / span
  return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, zoom]
}

/** How near the pane's edge a drag moves the board along, and how fast at the very edge, per frame. */
const EDGE = 40
const EDGE_SPEED = 15

/** How far the board moves this frame under a drag at `at`, in the pane's pixels: nothing, away from the edges. */
export function edgePan(at: XYPosition, pane: Dimensions): XYPosition {
  const along = (value: number, size: number): number => {
    // A pane too small to have a middle has no edges either.
    if (size < 2 * EDGE) return 0
    if (value < EDGE) return clamp((EDGE - value) / EDGE, 0, 1) * EDGE_SPEED
    if (value > size - EDGE) return -clamp((value - size + EDGE) / EDGE, 0, 1) * EDGE_SPEED
    return 0
  }
  return { x: along(at.x, pane.width), y: along(at.y, pane.height) }
}

/** How much of the board beyond the window is drawn, as a share of the window on each side. */
const MARGIN = 0.5
/** Past this many times the window, what is drawn is more than it is worth. */
const TOO_MUCH = 3

/**
 * The part of the board to draw, on a canvas that draws only what is near the window.
 *
 * It answers the one held for as long as the window is inside it, so panning about asks
 * nothing of the cards until the window comes to its edge, and never one by one.
 */
export function drawnRegion(shown: Rect, held: Rect | undefined): Rect {
  if (held && contains(held, shown) && held.width <= shown.width * TOO_MUCH) return held
  return grown(shown, { x: shown.width * MARGIN, y: shown.height * MARGIN })
}
