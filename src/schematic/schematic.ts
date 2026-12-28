// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A view reduced to its bands, its blocks and the main flows between them
 * (ADR-0053): what a person would draw by hand to say what a system does. Derived
 * and never stored, so there is nothing to keep in step with the board.
 */
import type { Translate } from '../i18n/strings'
import { LIFECYCLE_ORDER } from '../model/lifecycle'
import type { DesignDiagram, DesignModel, ElementId } from '../model/types'
import { flowsOf } from './flows'
import type { PlacedLine } from './flows'
import { inFlowOrder, linkCount, linksOf, orderBands, orderRow } from './order'
import type { Links } from './order'
import { drawnLines, plainAbout, readingOf, sortedIntoBands } from './parts'
import type { Bands, DrawnLine, Reading } from './parts'
import { bandsOf, hasBlocks, tilesOf } from './types'
import type { Schematic, SchematicBand, SchematicBlock, SchematicLevel } from './types'
import { SCHEMATIC_ENGLISH } from './words'

export type { SchematicLevel }

export type SchematicOptions = {
  /** The day it is of. Absent, the view's own day, and with neither no date is asked about. */
  day?: string
  /** The language its own words are in; a name is always the model's. English when absent. */
  t?: Translate
}

/** How many tiles wide a row of blocks may be, a block standing two tiles deep. */
const ROW_COLUMNS = 7
/** From here a block is given a row of its own, for the others to stand beside each other. */
const BLOCKS_WITH_A_BASE = 4

const columnsOf = (block: SchematicBlock) => Math.ceil(block.tiles.length / 2)
const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

/** Blocks cut into as few rows as hold them, as even as they come. */
function cutIntoRows(blocks: readonly SchematicBlock[]): SchematicBlock[][] {
  const most = Math.max(Math.ceil(total(blocks.map(columnsOf)) / ROW_COLUMNS), Math.ceil(blocks.length / BLOCKS_WITH_A_BASE), 1)
  const each = Math.ceil(blocks.length / most)
  return Array.from({ length: Math.ceil(blocks.length / each) }, (_, at) => blocks.slice(at * each, (at + 1) * each))
}

/**
 * The blocks of a band in rows. Where they do not fit one, the block the others
 * lean on takes the full width, on the side its own lines leave the band: under
 * them where it reads from below, over them where it answers what is above.
 */
function inRows(band: SchematicBand, links: Links, sides: { up: Links; down: Links }): SchematicBand {
  if (!hasBlocks(band) || band.placed) return band
  const { blocks } = band
  const byId = new Map(blocks.map((block) => [block.id, block]))
  const inOrder = (held: readonly SchematicBlock[]) => orderRow(held.map((block) => block.id), links).flatMap((id) => byId.get(id) ?? [])
  const placed = (rows: readonly (readonly SchematicBlock[])[]) => ({
    ...band, blocks: rows.flatMap((row, at) => row.map((block) => ({ ...block, row: at }))),
  })
  if (blocks.length < BLOCKS_WITH_A_BASE && total(blocks.map(columnsOf)) <= ROW_COLUMNS) return placed([inOrder(blocks)])
  const leaned = (block: SchematicBlock) => total(blocks.map((other) => (
    other === block ? 0 : linkCount(links, block.id, other.id) + linkCount(links, other.id, block.id)
  )))
  const base = [...blocks].sort((a, b) => leaned(b) - leaned(a) || b.tiles.length - a.tiles.length)[0]
  const rest = cutIntoRows(inOrder(blocks.filter((block) => block !== base)))
  const over = linkCount(sides.up, base.id, 'up') > linkCount(sides.down, base.id, 'down')
  return placed(over ? [[base], ...rest] : [...rest, [base]])
}

/** The parts of each block in the order their own lines run. */
function tilesInOrder(band: SchematicBand, links: Links): SchematicBand {
  return {
    ...band,
    blocks: band.blocks.map((block) => {
      const byId = new Map(block.tiles.map((tile) => [tile.id, tile]))
      return { ...block, tiles: inFlowOrder([...byId.keys()], links).flatMap((id) => byId.get(id) ?? []) }
    }),
  }
}

type Home = { band: string; block: string }

function homesOf(bands: readonly SchematicBand[]): Map<ElementId, Home> {
  return new Map(bands.flatMap((band) => band.blocks.flatMap((block) => (
    block.tiles.flatMap((tile) => [tile.id, ...(tile.holding ?? [])].map((id): [ElementId, Home] => [id, { band: band.id, block: block.id }]))
  ))))
}

/** A line to the edge of the subject is one to its nearest band: the one its other end stands beside. */
function placedLines(lines: readonly DrawnLine[], subject: ElementId | undefined, held: Bands, inside: readonly SchematicBand[]): PlacedLine[] {
  const homes = homesOf(bandsOf(held))
  const edge = (other: Home | undefined): Home | undefined => {
    const band = other?.band === held.outside?.id ? inside[inside.length - 1] : inside[0]
    return band && { band: band.id, block: '' }
  }
  return lines.flatMap((line): PlacedLine[] => {
    const [source, target] = [homes.get(line.sourceId), homes.get(line.targetId)]
    const from = line.sourceId === subject ? edge(target) : source
    const to = line.targetId === subject ? edge(source) : target
    // A platform is said by name and no line is drawn to it, as on the board.
    const runsOn = held.runsOn?.id
    return from && to && from.band !== runsOn && to.band !== runsOn ? [{ line, from, to }] : []
  })
}

function arranged(reading: Reading, held: Bands, lines: readonly DrawnLine[]): { bands: SchematicBand[]; placed: PlacedLine[] } {
  const inside = held.bands.filter((band) => band.place === 'inside')
  const above = held.bands.filter((band) => band.place === 'above')
  const first = placedLines(lines, reading.subject?.id, held, inside)
  const bandLinks = linksOf(first.filter((line) => line.from.block && line.to.block).map((line) => [line.from.band, line.to.band]))
  const other = 'band:'
  const named = inside.filter((band) => band.id !== other)
  const ordered = inside.some((band) => band.placed) ? inside : [...orderBands(named.map((band) => band.id), bandLinks, held.people?.id, held.outside?.id), other]
    .flatMap((id) => inside.find((band) => band.id === id) ?? [])
  const sequence = [...(held.people ? [held.people] : []), ...above, ...ordered, ...(held.outside ? [held.outside] : [])]
  const at = new Map(sequence.map((band, index) => [band.id, index]))
  const blockLinks = linksOf(first.map((line) => [line.from.block, line.to.block]))
  const leaving = (way: 'up' | 'down') => linksOf(first.flatMap(({ from, to }) => {
    const step = (at.get(to.band) ?? 0) - (at.get(from.band) ?? 0)
    if (Math.abs(step) !== 1) return []
    const down = step > 0
    return [[(way === 'down') === down ? from.block : to.block, way] as const]
  }))
  const sides = { up: leaving('up'), down: leaving('down') }
  const tileLinks = linksOf(lines.map((line) => [line.sourceId, line.targetId]))
  const bands = sequence.map((band) => tilesInOrder(inRows(band, blockLinks, sides), tileLinks))
  // The nearest band to the edge is only known now that they stand in order.
  return { bands, placed: placedLines(lines, reading.subject?.id, held, ordered) }
}

export function schematicOf(model: DesignModel, diagram: DesignDiagram, options: SchematicOptions = {}): Schematic {
  const t = options.t ?? SCHEMATIC_ENGLISH
  const reading = readingOf(model, diagram, options.day, t)
  const held = sortedIntoBands(reading)
  const { bands, placed } = arranged(reading, held, drawnLines(reading))
  const names = new Map(model.elements.map((element) => [element.id, element.name]))
  const { flows, hidden } = flowsOf({ bands, lines: placed, nameOf: (id) => names.get(id) ?? id, t })
  const people = bands.find((band) => band.place === 'people')
  const outside = bands.find((band) => band.place === 'outside')
  const own = bands.filter((band) => band.place === 'above' || band.place === 'inside')
  // The one part of a system nobody has taken apart is the system itself, and needs no frame round it.
  const whole = own.flatMap(tilesOf).some((tile) => tile.id === reading.subject?.id)
  const { subject } = reading
  const about = plainAbout(subject?.description)
  const seen = new Set(own.flatMap(tilesOf).map((tile) => tile.phase))
  return {
    title: reading.diagram.name, bands: own, flows, hidden,
    phases: LIFECYCLE_ORDER.filter((phase) => seen.has(phase)),
    ...(about ? { about } : {}),
    ...(subject && !whole && own.length > 0 ? { subject: { id: subject.id, name: subject.name } } : {}),
    ...(people ? { people } : {}),
    ...(outside ? { outside } : {}),
    ...(held.runsOn ? { runsOn: held.runsOn } : {}),
  }
}
