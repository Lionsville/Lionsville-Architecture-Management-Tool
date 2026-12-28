// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the view holds, sorted into the bands of a schematic, before anything is
 * known about which stands over which.
 *
 * Nothing is asked of anybody: a band is a part's category up to the chevron and
 * a block what follows it ("Planning > Forecast"), a landscape's blocks are its
 * groups, and what is outside is what the view already draws outside.
 */
import type { Translate } from '../i18n/strings'
import { asCategory, blockOf, layerOf, layersOf, placesLayers, type LayerPlan } from '../model/categories'
import { hoistedEnd, landedInterfaces } from '../model/containerDiagram'
import { isGoneOn, phaseAt } from '../model/lifecycle'
import { livenessOf } from '../model/liveness'
import { isFlow } from '../model/relations'
import type { DesignDiagram, DesignElement, DesignModel, DiagramMember, ElementId, Relation } from '../model/types'
import { zoneMenuLabel } from '../model/zones'
import type { BandPlace, SchematicBand, SchematicBlock, SchematicTile } from './types'

/** One member of the view with what it is, and where the view put it. */
export type Part = { element: DesignElement; member: DiagramMember }

/** What the schematic is read off: the view, or the inside of the one application a landscape is about. */
export type Reading = {
  model: DesignModel
  diagram: DesignDiagram
  /** What the view is about; a landscape has none. */
  subject?: DesignElement
  parts: Part[]
  day?: string
  t: Translate
}

export type DrawnLine = { relation: Relation; sourceId: ElementId; targetId: ElementId }

const isPlatform = (element: DesignElement) => element.kind === 'platform' || element.kind === 'platformService'

/**
 * A landscape with one application on it says nothing the application's own view
 * does not say better, so where it has one that is what is read: its members, with
 * the people, the systems and the platforms only the landscape draws.
 */
function readFrom(model: DesignModel, diagram: DesignDiagram): DesignDiagram {
  if (diagram.kind !== 'layer7') return diagram
  const byId = new Map(model.elements.map((element) => [element.id, element]))
  const applications = (diagram.members ?? []).filter((member) => {
    const element = byId.get(member.id)
    return element?.kind === 'application' && !element.outside && (member.zone ?? 'landscape') === 'landscape'
  })
  if (applications.length !== 1) return diagram
  const inner = model.diagrams.find((one) => one.kind === 'container' && one.applicationElementId === applications[0].id)
  if (!inner || !model.elements.some((element) => element.parentId === applications[0].id)) return diagram
  const zones = new Map((diagram.members ?? []).map((member) => [member.id, member]))
  const members = (inner.members ?? []).map((member) => zones.get(member.id) ?? member)
  const held = new Set(members.map((member) => member.id))
  return {
    ...inner, name: diagram.name,
    members: [...members, ...(diagram.members ?? []).filter((member) => !held.has(member.id))],
  }
}

export function readingOf(model: DesignModel, view: DesignDiagram, day: string | undefined, t: Translate): Reading {
  const diagram = readFrom(model, view)
  const byId = new Map(model.elements.map((element) => [element.id, element]))
  const on = day ?? view.asOf
  const parts = (diagram.members ?? []).flatMap((member): Part[] => {
    const element = byId.get(member.id)
    return element && !(on && isGoneOn(element, on)) ? [{ element, member }] : []
  })
  const subject = diagram.kind === 'container' && diagram.applicationElementId !== undefined
    ? byId.get(diagram.applicationElementId) : undefined
  return { model, diagram, parts, t, ...(subject ? { subject } : {}), ...(on ? { day: on } : {}) }
}

/**
 * The lines the view draws, by the rules the board has (`editor/graph.buildEdges`):
 * a flow and nothing else, where it lands instead of at the boundary, another
 * application's part at that application, and only on the days it is there.
 */
export function drawnLines({ model, diagram, parts, day }: Reading): DrawnLine[] {
  const byId = new Map(model.elements.map((element) => [element.id, element]))
  const placed = new Set(parts.map((part) => part.element.id))
  const landed = landedInterfaces(model.relations, (id) => byId.get(id), diagram, placed)
  const live = day ? livenessOf(model) : undefined
  // What is on the view is drawn as itself; only what is not may stand at its application.
  const endOf = (id: ElementId) => (placed.has(id) ? id : hoistedEnd((held) => byId.get(held), diagram, id))
  return model.relations.flatMap((relation): DrawnLine[] => {
    if (!isFlow(relation) || landed.has(relation.id)) return []
    const sourceId = endOf(relation.sourceId)
    const targetId = endOf(relation.targetId)
    if (sourceId === targetId || !placed.has(sourceId) || !placed.has(targetId)) return []
    if (live && day && !live.windowHolds(relation, day)) return []
    return [{ relation, sourceId, targetId }]
  })
}

/** A description's first paragraph with its marks taken off: what a tile and the page's own line say. */
export function plainAbout(description: string | undefined): string | undefined {
  const first = (description ?? '').split(/\n\s*\n/).map((one) => one.trim()).find((one) => one !== '' && !/^(#|```|\||!\[)/.test(one))
  const plain = first
    ?.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s*(?:[-*>]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  return plain || undefined
}

function tileOf({ element }: Part, reading: Reading): SchematicTile {
  const opens = reading.model.diagrams.some((one) => (
    one.kind === 'container' && one.applicationElementId === element.id && one.id !== reading.diagram.id
  ))
  const about = plainAbout(element.description)
  return {
    id: element.id, name: element.name, kind: element.kind,
    phase: reading.day ? phaseAt(element, reading.day) : element.lifecycle,
    ...(element.technology ? { technology: element.technology } : {}),
    ...(about ? { about } : {}),
    ...(opens ? { opens: true as const } : {}),
    ...(element.iconKey ? { iconKey: element.iconKey } : {}),
    ...(element.accentColor ? { accent: element.accentColor } : {}),
  }
}

/** "Planning > Forecast" is the block Forecast of the band Planning. */
export function bandAndBlock(category: string | undefined): { band?: string; block?: string } {
  const [band, block] = [layerOf(category ?? ''), blockOf(category ?? '')]
  return { ...(band ? { band } : {}), ...(block ? { block } : {}) }
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en') || (a < b ? -1 : 1)

/** Parts by a word said of each, by name, with those that say none last under `other`. */
function grouped(parts: readonly Part[], wordOf: (part: Part) => string | undefined): { word?: string; parts: Part[] }[] {
  const held = new Map<string | undefined, Part[]>()
  for (const part of parts) {
    const word = wordOf(part)
    held.set(word, [...(held.get(word) ?? []), part])
  }
  const words = [...held.keys()].filter((word): word is string => word !== undefined).sort(byName)
  return [
    ...words.map((word) => ({ word, parts: held.get(word) ?? [] })),
    ...(held.has(undefined) ? [{ parts: held.get(undefined) ?? [] }] : []),
  ]
}

function bandOf(reading: Reading, id: string, place: BandPlace, name: string, groups: { word?: string; parts: Part[] }[]): SchematicBand {
  const named = groups.length > 1
  const blocks = groups.map((group, at): SchematicBlock => ({
    id: named ? `block:${id}/${group.word ?? ''}` : `block:${id}`,
    ...(named ? { name: group.word ?? reading.t('schematic.other') } : {}),
    row: at,
    tiles: [...group.parts].sort((a, b) => byName(a.element.name, b.element.name)).map((part) => tileOf(part, reading)),
  }))
  return { id, place, name, blocks }
}

/**
 * The bands an application placed (`model/categories.ts`). A layer with a row to itself is
 * a band with its blocks where they were put; the ones that share a row are one band, a
 * block each, so they stand side by side and an arrow ends at the one it is for.
 */
function placedBands(reading: Reading, owner: DesignElement, parts: readonly Part[]): SchematicBand[] {
  const layers = layersOf(owner, parts.map((part) => part.element.category))
  const inCategory = (category: string) => parts.filter((part) => asCategory(part.element.category ?? '') === category)
  const inLayer = (layer: LayerPlan) => (layer.blocks.length > 0 ? layer.blocks.flatMap((block) => inCategory(block.category)) : inCategory(layer.name))
  const block = (id: string, name: string | undefined, row: number, held: readonly Part[]): SchematicBlock =>
    ({ id: `block:${id}`, ...(name !== undefined ? { name } : {}), row, tiles: held.map((part) => tileOf(part, reading)) })
  const other = reading.t('schematic.other')
  return [...new Set(layers.map((layer) => layer.row))].flatMap((row): SchematicBand[] => {
    const held = layers.filter((layer) => layer.row === row && inLayer(layer).length > 0)
    if (held.length === 0) return []
    const [only] = held
    if (held.length > 1) {
      return [{ id: `band:row ${row}`, place: 'inside', name: '', placed: true, blocks: held.map((layer) => block(layer.name, layer.name || other, 0, inLayer(layer))) }]
    }
    const blocks = only.blocks.filter((one) => inCategory(one.category).length > 0)
    return [{
      id: `band:${only.name}`, place: 'inside', name: only.name || other, placed: true,
      blocks: blocks.length > 0 ? blocks.map((one) => block(`${only.name}/${one.name ?? ''}`, one.name ?? other, one.row, inCategory(one.category))) : [block(only.name, undefined, 0, inLayer(only))],
    }]
  })
}

/** The bands categories make: one per word before the chevron, with a block per word after it. */
function categoryBands(reading: Reading, parts: readonly Part[]): SchematicBand[] {
  if (reading.subject && placesLayers(reading.subject)) return placedBands(reading, reading.subject, parts)
  const said = (part: Part) => bandAndBlock(part.element.category)
  return grouped(parts, (part) => said(part).band).map(({ word, parts: held }) => {
    const blocks = grouped(held, (part) => said(part).block)
    // One block and nothing beside it is a band with a longer name.
    const only = blocks.length === 1 ? blocks[0].word : undefined
    const name = word === undefined ? reading.t('schematic.other') : only ? `${word} > ${only}` : word
    return bandOf(reading, `band:${word ?? ''}`, 'inside', name, blocks)
  })
}

/** A landscape's applications: its groups as blocks, or their categories where nobody drew a group. */
function landscapeBands(reading: Reading, parts: readonly Part[]): SchematicBand[] {
  if (parts.length === 0) return []
  const names = new Map((reading.diagram.groups ?? []).map((group) => [group.id, group.name]))
  const groupOf = (part: Part) => (part.member.group === undefined ? undefined : names.get(part.member.group))
  const byGroup = parts.some((part) => groupOf(part) !== undefined)
  if (!byGroup && parts.some((part) => bandAndBlock(part.element.category).block)) return categoryBands(reading, parts)
  const groups = grouped(parts, byGroup ? groupOf : (part) => part.element.category?.trim() || undefined)
  return [bandOf(reading, 'band:landscape', 'inside', reading.t('schematic.applications'), groups)]
}

/** Blocks of one system each say nothing the systems do not, and more than this many are a wall. */
const OUTSIDE_BLOCKS = 4

/** What is outside: under the one word all of them share, in blocks where a few words cover them, and plain otherwise. */
function outsideBand(reading: Reading, parts: readonly Part[]): SchematicBand | undefined {
  if (parts.length === 0) return undefined
  const { t, model } = reading
  const nameOf = (id: ElementId | undefined) => model.elements.find((element) => element.id === id)?.name
  // A container's category is a layer of the application it is in, and out here that application is what says where it is from.
  const wordOf = ({ element }: Part) => (element.kind === 'component' ? nameOf(element.parentId)
    : element.category?.trim() || (element.outside ? nameOf(element.partyId) : undefined))
  const groups = grouped(parts, wordOf)
  const all = t(parts.every((part) => part.element.outside || part.member.zone === 'externalSystems') ? 'schematic.outside' : 'schematic.around')
  if (groups.length === 1) return bandOf(reading, 'outside', 'outside', parts.length > 1 ? groups[0].word ?? all : all, groups)
  const worth = groups.length <= OUTSIDE_BLOCKS && parts.length >= groups.length * 2
  return bandOf(reading, 'outside', 'outside', all, worth ? groups : [{ parts: [...parts] }])
}

/** The platforms by name, a platform that sits inside another here counted in it and not said. */
function runsOnBand(reading: Reading, parts: readonly Part[]): SchematicBand | undefined {
  if (parts.length === 0) return undefined
  const here = new Map(parts.map((part) => [part.element.id, part.element]))
  const topOf = (id: ElementId): ElementId => {
    const seen = new Set<ElementId>()
    let at = id
    for (;;) {
      seen.add(at)
      const parent = here.get(at)?.parentId
      if (parent === undefined || !here.has(parent) || seen.has(parent)) return at
      at = parent
    }
  }
  const inside = new Map<ElementId, ElementId[]>()
  const tops = parts.filter(({ element }) => {
    const top = topOf(element.id)
    if (top !== element.id) inside.set(top, [...(inside.get(top) ?? []), element.id])
    return top === element.id
  })
  const band = bandOf(reading, 'runsOn', 'runsOn', reading.t('schematic.runsOn'), [{ parts: tops }])
  return {
    ...band,
    blocks: band.blocks.map((block) => ({
      ...block, tiles: block.tiles.map((tile) => (inside.has(tile.id) ? { ...tile, holding: inside.get(tile.id) } : tile)),
    })),
  }
}

export type Bands = { people?: SchematicBand; bands: SchematicBand[]; outside?: SchematicBand; runsOn?: SchematicBand }

export function sortedIntoBands(reading: Reading): Bands {
  const { subject, t } = reading
  const taken = new Set<Part>()
  const take = (which: (part: Part) => boolean) => {
    const held = reading.parts.filter((part) => !taken.has(part) && which(part))
    held.forEach((part) => taken.add(part))
    return held
  }
  if (subject) take((part) => part.element.id === subject.id)
  const people = take((part) => part.element.kind === 'actor')
  const inside = subject ? take((part) => part.element.kind === 'component' && part.element.parentId === subject.id) : []
  const runsOn = take((part) => isPlatform(part.element) || (!subject && part.member.zone === 'management'))
  const channels = take((part) => part.member.zone === 'inputChannels' && !part.element.outside)
  const outside = take((part) => subject !== undefined || part.member.zone === 'externalSystems' || part.element.outside === true)
  const rest = take(() => true)
  // A system nobody has taken apart yet is its own one part, with what is around it.
  const whole = subject && inside.length === 0 ? reading.parts.filter((part) => part.element.id === subject.id) : []
  const above = channels.length > 0
    ? [bandOf(reading, 'channels', 'above', zoneMenuLabel('inputChannels', t), [{ parts: channels }])] : []
  const held = { outside: outsideBand(reading, outside), runsOn: runsOnBand(reading, runsOn) }
  return {
    ...(people.length > 0 ? { people: bandOf(reading, 'people', 'people', t('schematic.people'), [{ parts: people }]) } : {}),
    bands: [...above, ...(inside.length > 0 ? categoryBands(reading, inside) : landscapeBands(reading, [...whole, ...rest]))],
    ...(held.outside ? { outside: held.outside } : {}),
    ...(held.runsOn ? { runsOn: held.runsOn } : {}),
  }
}
