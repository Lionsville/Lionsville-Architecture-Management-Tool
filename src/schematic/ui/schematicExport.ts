// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A schematic as one SVG, whole on its own: for a file, a page and a test. It
 * draws the layout and works nothing out, so it says what the screen says.
 */
import { coloursOf, SCALE } from '../../widgets/kit/tokens'
import type { AccentShades, Mode } from '../../widgets/kit/tokens'
import type { Point } from '../../model/types'
import type { ArrowBox, BandBox, SchematicLayout, TextBox, TileBox } from '../schematicLayout'
import type { Schematic } from '../types'
import { BAND_FILL, inkIn, PAGE_PAINT, phasePaint, tilePaint } from './paint'
import type { Ink, Paint } from './paint'
import { ARROW_HEAD, arrowPath, headAt, OPENS_MARK } from './shapes'

const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** XML takes no control characters at all, escaped or not. */
// eslint-disable-next-line no-control-regex
const said = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, (one) => ENTITY[one])
const num = (value: number) => `${Math.round(value * 100) / 100}`

type Anchor = 'start' | 'middle'
type Words = { ink: string; weight?: number; anchor?: Anchor }

function text(box: TextBox, { ink, weight = 400, anchor = 'start' }: Words): string {
  const x = anchor === 'middle' ? box.x + box.width / 2 : box.x
  const line = box.height / box.lines.length
  return box.lines.map((words, at) => (
    `<text x="${num(x)}" y="${num(box.y + line * at + line / 2 + box.size * 0.33)}" font-size="${box.size}" font-weight="${weight}" fill="${ink}"${anchor === 'middle' ? ' text-anchor="middle"' : ''}>${said(words)}</text>`
  )).join('')
}

type Box = { x: number; y: number; width: number; height: number }
type Look = { fill: string; stroke?: string; radius?: number; thick?: number; dashed?: boolean }

function rect(box: Box, { fill, stroke, radius = 6, thick = 1, dashed }: Look): string {
  return `<rect x="${num(box.x)}" y="${num(box.y)}" width="${num(box.width)}" height="${num(box.height)}" rx="${radius}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${thick}"` : ''}${dashed ? ' stroke-dasharray="6 4"' : ''}/>`
}

/** `shades` is the accent an environment has of its own, where it has one. */
export function schematicSvg(schematic: Schematic, layout: SchematicLayout, theme: Mode = 'light', shades?: AccentShades): string {
  const colours = coloursOf(theme, shades)
  const ink = (held: Ink) => colours[inkIn(held, theme)]
  const several = schematic.phases.length > 1
  const strong = Number(SCALE['fw-strong'])

  const painted = (paint: Paint) => ({ fill: ink(paint.fill), stroke: ink(paint.edge), dashed: paint.dashed === true })
  const tile = (box: TileBox, band: BandBox) => {
    const paint = tilePaint(band.place, box.tile.phase, several)
    const detail = layout.level === 3 && band.place !== 'runsOn'
    const name = text(box.name, { ink: ink(paint.ink), weight: band.place === 'runsOn' ? 400 : detail ? strong : 500, anchor: detail ? 'start' : 'middle' })
    const words = [box.technology, box.about].flatMap((held) => (held ? [text(held, { ink: ink(paint.ink) })] : []))
    const mark = box.tile.opens ? `<path d="${OPENS_MARK}" transform="translate(${num(box.x + box.width - 16)} ${num(box.y + 10)})" fill="none" stroke="${ink(paint.ink)}" stroke-width="1.5"/>` : ''
    return `<g data-element="${said(box.tile.id)}"><title>${said(box.tile.name)}</title>${rect(box, painted(paint))}${name}${words.join('')}${mark}</g>`
  }
  const band = (box: BandBox) => {
    const blocks = box.blocks.map((block) => [
      box.rich ? rect(block, { fill: ink(PAGE_PAINT.block), stroke: ink(PAGE_PAINT.blockEdge), thick: 0.75 }) : '',
      block.name ? text(block.name, { ink: ink(PAGE_PAINT.blockName), weight: strong }) : '',
      block.count ? text(block.count, { ink: ink(PAGE_PAINT.count) }) : '',
      ...block.tiles.map((one) => tile(one, box)),
    ].join(''))
    const count = box.count ? text(box.count, { ink: ink(PAGE_PAINT.count) }) : ''
    return `<g data-band="${said(box.id)}">${rect(box, { fill: ink(BAND_FILL[box.place]) })}${text(box.name, { ink: ink(PAGE_PAINT.bandName), weight: strong })}${count}${blocks.join('')}</g>`
  }
  const arrow = ({ flow, points, heads, label, over }: ArrowBox) => {
    const head = (from: Point, to: Point) => {
      const at = headAt(from, to)
      return `<path d="${ARROW_HEAD}" transform="translate(${num(at.x)} ${num(at.y)}) rotate(${num(at.angle)})" fill="${ink(PAGE_PAINT.arrow)}"/>`
    }
    const ground = over ? rect({ x: label.x - 6, y: label.y - 4, width: label.width + 12, height: label.height + 8 }, { fill: ink(schematic.subject ? 'surface' : 'canvas-ground'), radius: 3 }) : ''
    return [
      `<g data-flow="${said(flow.id)}"><title>${said(flow.title)}</title>`,
      `<path d="${arrowPath(points)}" fill="none" stroke="${ink(PAGE_PAINT.arrow)}" stroke-width="1.5"/>`,
      heads.end ? head(points[points.length - 2], points[points.length - 1]) : '',
      heads.start ? head(points[1], points[0]) : '',
      ground, text(label, { ink: ink(PAGE_PAINT.arrowLabel), anchor: over || flow.route === 'beside' ? 'middle' : 'start' }), '</g>',
    ].join('')
  }
  const key = layout.key.map((one) => rect(one.swatch, { ...painted(phasePaint(one.phase)), radius: 3 }) + text(one.name, { ink: ink(PAGE_PAINT.key) }))
  const { frame } = layout

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(layout.width)} ${num(layout.height)}" width="${num(layout.width)}" height="${num(layout.height)}" font-family="${said(SCALE['font-ui'])}" role="img">`,
    `<title>${said(schematic.title)}</title>`,
    `<rect width="100%" height="100%" fill="${ink(PAGE_PAINT.ground)}"/>`,
    text(layout.title, { ink: ink(PAGE_PAINT.title), weight: strong }),
    layout.about ? text(layout.about, { ink: ink(PAGE_PAINT.about) }) : '',
    ...key,
    frame ? rect(frame, { fill: ink(PAGE_PAINT.frame), stroke: ink(PAGE_PAINT.frameEdge), thick: 1.5, radius: 10 }) + text(frame.name, { ink: ink(PAGE_PAINT.frameName), weight: strong }) : '',
    ...layout.bands.map(band),
    ...layout.arrows.map(arrow),
    '</svg>',
  ].join('')
}
