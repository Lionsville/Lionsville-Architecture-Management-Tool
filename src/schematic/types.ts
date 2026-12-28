// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What a schematic is made of (ADR-0053): bands, the blocks in them, the tiles in
 * those, and one arrow where many lines run the same way. Data, with no place yet:
 * `schematicLayout.ts` says where each of these goes.
 */
import type { ElementId, ElementKind, Lifecycle } from '../model/types'

/** How much it says: 1 the bands and blocks with a count, 2 their parts by name, 3 what each part is. */
export type SchematicLevel = 1 | 2 | 3

export type SchematicTile = {
  id: ElementId
  name: string
  kind: ElementKind
  /** The phase it is in on the day the schematic is of. */
  phase: Lifecycle
  technology?: string
  /** What it does, in plain text: the first paragraph of its description. */
  about?: string
  /** There is a view under it, to go into. */
  opens?: true
  /** A platform that others here sit inside: they are not said, only counted. */
  holding?: ElementId[]
  iconKey?: string
  accent?: string
}

export type SchematicBlock = {
  id: string
  /** Absent for the one block of a plain band, whose tiles stand in the band itself. */
  name?: string
  /** Which row of its band it stands in, from the top. */
  row: number
  tiles: SchematicTile[]
}

/** Where a band belongs on the page, top to bottom. `inside` is what the subject's frame holds. */
export type BandPlace = 'people' | 'above' | 'inside' | 'outside' | 'runsOn'

export type SchematicBand = {
  id: string
  place: BandPlace
  name: string
  /** Somebody said where it and its blocks stand, so neither is ordered by its lines. */
  placed?: true
  /** One unnamed block, or several named ones in reading order: rows top down, left to right in a row. */
  blocks: SchematicBlock[]
}

/** One line of the model behind an arrow, with the names a list of them says. */
export type SchematicLine = {
  relationId: string
  sourceId: ElementId
  targetId: ElementId
  source: string
  target: string
  label?: string
  protocol?: string
  both?: true
}

/**
 * `gap` runs down or up between two things that stand over each other, `beside` between two blocks in one row,
 * `margin` along the side, past the bands between its ends.
 */
export type FlowRoute = 'gap' | 'beside' | 'margin'

export type SchematicFlow = {
  id: string
  /** The ids of a band or a block. Where it runs one way, from the one that starts it. */
  from: string
  to: string
  both: boolean
  count: number
  relationIds: string[]
  lines: SchematicLine[]
  /** What the arrow says, and what it says where that has no room. */
  label: string
  short: string
  /** Everything it carries, for a hover. */
  title: string
}

export type DrawnFlow = SchematicFlow & { route: FlowRoute }

export type Schematic = {
  title: string
  about?: string
  /** The system the view is about, drawn as a frame round its bands. Absent on a landscape. */
  subject?: { id: ElementId; name: string }
  people?: SchematicBand
  /** What the view is of, top to bottom: any band of channels first, then the bands inside. */
  bands: SchematicBand[]
  outside?: SchematicBand
  runsOn?: SchematicBand
  /** The few that are drawn. */
  flows: DrawnFlow[]
  /** The rest: inside a block, or between two that do not stand side by side. Counted and never lost. */
  hidden: SchematicFlow[]
  /** The phases its parts are in, in the order a thing goes through them. A key is worth drawing from two. */
  phases: Lifecycle[]
}

/** Every band on the page, top to bottom. */
export function bandsOf(schematic: Pick<Schematic, 'people' | 'bands' | 'outside' | 'runsOn'>): SchematicBand[] {
  const { people, bands, outside, runsOn } = schematic
  return [...(people ? [people] : []), ...bands, ...(outside ? [outside] : []), ...(runsOn ? [runsOn] : [])]
}

/** A band with blocks of its own names them; a plain one is its tiles. */
export function hasBlocks(band: SchematicBand): boolean {
  return band.blocks.some((block) => block.name !== undefined)
}

export function tilesOf(band: SchematicBand): SchematicTile[] {
  return band.blocks.flatMap((block) => block.tiles)
}
