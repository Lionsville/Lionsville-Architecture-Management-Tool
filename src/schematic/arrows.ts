// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where the arrows run and where their words stand. Between two bands or two
 * blocks a straight line in the room left for it; past a band, down the margin.
 */
import type { Point, Rect } from '../model/types'
import type { BandBox, BlockBox, TextBox } from './schematicLayout'
import { clipped, textWidth, wrapped } from './text'
import type { DrawnFlow } from './types'

/** The room between two things one over the other that an arrow and its words take. */
export const GAP = 54
/** The room between two blocks side by side, for the same. */
export const BESIDE_ROOM = 128
/** The room down a side of the page, for a line and its words over it. */
export const MARGIN = 150

const LABEL = 16
const LABEL_LINE = 20
/** Between a line and the words beside it. */
const CLEAR = 12

export type ArrowBox = {
  flow: DrawnFlow
  /** From the end it starts at, every leg level or upright. */
  points: Point[]
  heads: { start: boolean; end: boolean }
  label: TextBox
  /** The words stand on the line, on a ground of their own, and not beside it. */
  over: boolean
}

type Drawn = { bands: readonly BandBox[]; frame?: Rect & { name: TextBox } }
type End = Rect & { band: BandBox; block?: BlockBox }

function endsById(bands: readonly BandBox[]): Map<string, End> {
  const ends = new Map<string, End>()
  for (const band of bands) {
    const { x, y, width, height } = band
    ends.set(band.id, { x, y, width, height, band })
    if (band.rich) for (const block of band.blocks) ends.set(block.id, { x: block.x, y: block.y, width: block.width, height: block.height, band, block })
  }
  return ends
}

const middle = (rect: Rect) => rect.x + rect.width / 2

/** As many lines as before and no word alone on the last: the narrowest width that still takes no more of them. */
function evenly(text: string, width: number): string[] {
  let lines = wrapped(text, width, LABEL)
  for (let less = width - 8; less > width / 2; less -= 8) {
    const tried = wrapped(text, less, LABEL)
    if (tried.length > lines.length || tried.some((line) => textWidth(line, LABEL) > less)) break
    lines = tried
  }
  return lines
}

/** Words in the lines there are, and the count alone where they need more. */
function fitted(flow: DrawnFlow, width: number, most: number): string[] {
  const whole = evenly(flow.label, width)
  if (whole.length <= most && whole.every((line) => textWidth(line, LABEL) <= width)) return whole
  // Two words and an ellipsis tell less than the count does.
  return width * most > 260 ? clipped(flow.label, width, LABEL, most) : clipped(flow.short, width, LABEL, 1)
}

function boxOf(lines: string[], at: Point): TextBox {
  return { x: at.x, y: at.y, width: Math.max(...lines.map((line) => textWidth(line, LABEL))), height: lines.length * LABEL_LINE, lines, size: LABEL }
}

function headsOf(flow: DrawnFlow) {
  return { start: flow.both, end: true }
}

/** Upright, at the middle of the narrower of the two, and clear of the name of a band it goes through. */
function upright(flow: DrawnFlow, from: End, to: End, frame: Drawn['frame']): ArrowBox {
  const [upper, lower] = from.y < to.y ? [from, to] : [to, from]
  const narrow = upper.width <= lower.width ? upper : lower
  const least = Math.max(upper.x, lower.x)
  const most = Math.min(upper.x + upper.width, lower.x + lower.width)
  let x = Math.min(Math.max(middle(narrow), least), most)
  const top = upper.y + upper.height
  const passed = lower.block && upper.band !== lower.band ? lower.band.name : undefined
  if (passed && x > passed.x - CLEAR && x < passed.x + passed.width + CLEAR) x = Math.min(passed.x + passed.width + CLEAR, most - CLEAR)
  // The words stand in the room between the two bands, or the two blocks where both are in one.
  const bandFoot = upper.band.y + upper.band.height
  const frameFoot = frame ? frame.y + frame.height : 0
  // Out of the frame, they stand under its edge and never on it.
  const roomTop = upper.band === lower.band ? top : frameFoot > bandFoot && frameFoot < lower.band.y ? frameFoot : bandFoot
  const roomEnd = Math.min(upper.band === lower.band ? lower.y : lower.band.y, roomTop + GAP)
  const rightEdge = upper.band === lower.band ? narrow.x + narrow.width : upper.band.x + upper.band.width
  const lines = fitted(flow, rightEdge - x - CLEAR, 2)
  const height = lines.length * LABEL_LINE
  const label = boxOf(lines, { x: x + CLEAR, y: (roomTop + roomEnd - height) / 2 })
  const points = from === upper ? [{ x, y: top }, { x, y: lower.y }] : [{ x, y: lower.y }, { x, y: top }]
  return { flow, points, heads: headsOf(flow), label, over: false }
}

/** Level, between two blocks of one row, with its words over it. */
function level(flow: DrawnFlow, from: End, to: End): ArrowBox {
  const [left, right] = from.x < to.x ? [from, to] : [to, from]
  const [start, end] = [left.x + left.width, right.x]
  const y = left.y + left.height / 2
  const lines = fitted(flow, end - start - CLEAR, 4)
  const height = lines.length * LABEL_LINE
  const wide = Math.max(...lines.map((line) => textWidth(line, LABEL)))
  const label = boxOf(lines, { x: (start + end - wide) / 2, y: y - 6 - height })
  const points = from === left ? [{ x: start, y }, { x: end, y }] : [{ x: end, y }, { x: start, y }]
  return { flow, points, heads: headsOf(flow), label, over: false }
}

/** How far down its band a line of the margin leaves or arrives: beside the first row of a tall one. */
const sideOf = (end: Rect) => end.y + Math.min(end.height / 2, 60)

/** Down the margin, out of the side of one band and into the side of the other. */
function alongside(flow: DrawnFlow, from: End, to: End, x: number, frame: Drawn['frame']): ArrowBox {
  const edge = x < from.x ? (end: End) => end.x : (end: End) => end.x + end.width
  const points = [{ x: edge(from), y: sideOf(from) }, { x, y: sideOf(from) }, { x, y: sideOf(to) }, { x: edge(to), y: sideOf(to) }]
  const lines = fitted(flow, MARGIN - 20, 5)
  const height = lines.length * LABEL_LINE
  const [top, foot] = [Math.min(points[1].y, points[2].y), Math.max(points[1].y, points[2].y)]
  // Where it goes in through the frame, the words stand on the side with more room, never on the frame's own line.
  const inside = frame && frame.y > top && frame.y < foot ? frame.y : top
  const outside = frame && frame.y + frame.height > top && frame.y + frame.height < foot ? frame.y + frame.height : foot
  const wide = Math.max(...lines.map((line) => textWidth(line, LABEL)))
  const label = boxOf(lines, { x: x - wide / 2, y: (inside + outside - height) / 2 })
  return { flow, points, heads: headsOf(flow), label, over: true }
}

export function arrowsOf(flows: readonly DrawnFlow[], drawn: Drawn, margins: { left: number; right: number }): ArrowBox[] {
  const ends = endsById(drawn.bands)
  let along = 0
  return flows.flatMap((flow): ArrowBox[] => {
    const [from, to] = [ends.get(flow.from), ends.get(flow.to)]
    if (!from || !to) return []
    if (flow.route === 'gap') return [upright(flow, from, to, drawn.frame)]
    if (flow.route === 'beside') return [level(flow, from, to)]
    along += 1
    return [alongside(flow, from, to, along === 1 ? margins.left : margins.right, drawn.frame)]
  })
}
