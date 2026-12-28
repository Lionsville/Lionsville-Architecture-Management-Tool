// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { element } from '../model/testFixtures'
import { exampleScopes } from '../adapters/folder/format/exampleFolder'
import acmeLogistics from '../adapters/folder/format/examples/acme-logistics.json' with { type: 'json' }
import type { DesignDiagram, DesignModel } from '../model/types'
import { schematicOf } from './schematic'
import { layoutSchematic, tileBoxes, tileName } from './schematicLayout'
import type { Point, Rect, SchematicLayout, TextBox } from './schematicLayout'
import { atlas, landscape } from './testing/atlas'
import { ATLAS_ELEMENTS } from './testing/atlas'
import { textWidth } from './text'
import { bandsOf, tilesOf } from './types'
import type { SchematicLevel } from './types'

const shipped = exampleScopes(acmeLogistics, 'example').find((scope) => scope.model.diagrams.some((one) => one.kind === 'container'))
if (!shipped) throw new Error('The shipped example has a container view.')
const shippedView = (kind: DesignDiagram['kind']) => {
  const diagram = shipped.model.diagrams.find((one) => one.kind === kind)
  if (!diagram) throw new Error(`The shipped example has a ${kind} view.`)
  return { model: shipped.model as DesignModel, diagram }
}

/** Names nobody would like to draw. */
const unkind = () => {
  const elements = ATLAS_ELEMENTS.map((one, at) => (at % 3 === 0 ? { ...one, name: `${one.name} und Fahrplanauskunftsdienstleistungsverwaltung` } : one))
  return atlas({ elements: [...elements, element('odd', { kind: 'component', parentId: 'atlas', name: 'Odd', category: 'A category with a very long name that goes on · And a block that does too, at length' })] })
}

const BOARDS: Record<string, () => { model: DesignModel; diagram: DesignDiagram }> = {
  'a container view': atlas, 'a landscape': landscape, 'a landscape by category': () => landscape(false), 'long names': unkind,
  'the shipped landscape': () => shippedView('layer7'), 'the shipped container view': () => shippedView('container'),
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01
const within = (inner: Rect, outer: Rect) => inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01
  && inner.x + inner.width <= outer.x + outer.width + 0.01 && inner.y + inner.height <= outer.y + outer.height + 0.01

const tiles = (layout: SchematicLayout) => [...tileBoxes(layout).values()]
const legs = (points: readonly Point[]): Rect[] => points.slice(1).map((to, at) => {
  const from = points[at]
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.max(Math.abs(to.x - from.x), 0.02), height: Math.max(Math.abs(to.y - from.y), 0.02) }
})
/** The room the words take, not the box they may use. */
const inkOf = (box: TextBox): Rect => ({ ...box, width: Math.max(...box.lines.map((line) => textWidth(line, box.size))) })
const pairs = <T,>(all: readonly T[]) => all.flatMap((a, at) => all.slice(at + 1).map((b) => [a, b] as const))

describe.each(Object.entries(BOARDS))('%s laid out', (_, make) => {
  const { model, diagram } = make()
  const schematic = schematicOf(model, diagram)

  describe.each([1, 2, 3] as SchematicLevel[])('at level %i', (level) => {
    const layout = layoutSchematic(schematic, { level })

    it('keeps everything on the page and nothing on something else', () => {
      const page = { x: 0, y: 0, width: layout.width, height: layout.height }
      for (const band of layout.bands) {
        expect(within(band, page), band.id).toBe(true)
        for (const block of band.blocks) {
          expect(within(block, band), block.id).toBe(true)
          for (const tile of block.tiles) expect(within(tile, block), tile.tile.name).toBe(true)
        }
        for (const [a, b] of pairs(band.blocks)) expect(overlap(a, b)).toBe(false)
      }
      for (const [a, b] of pairs(layout.bands)) expect(overlap(a, b)).toBe(false)
      for (const [a, b] of pairs(tiles(layout))) expect(overlap(a, b)).toBe(false)
      if (layout.frame) for (const band of layout.bands) expect(within(band, layout.frame)).toBe(band.place === 'inside')
    })

    it('says every name whole and inside its tile', () => {
      if (level === 1) { expect(tiles(layout)).toEqual([]); return }
      expect(tiles(layout).map((box) => box.tile.id).sort()).toEqual(bandsOf(schematic).flatMap(tilesOf).map((tile) => tile.id).sort())
      for (const box of tiles(layout)) {
        expect(box.name.lines.join('').replace(/\s/g, '')).toBe(tileName(box.tile).replace(/\s/g, ''))
        for (const words of [box.name, box.technology, box.about]) if (words) expect(within(inkOf(words), box), box.tile.name).toBe(true)
      }
    })

    it('names each band and block clear of the tiles', () => {
      const named = layout.bands.flatMap((band) => [band.name, ...band.blocks.flatMap((block) => (block.name ? [block.name] : []))]).map(inkOf)
      for (const words of named) for (const tile of tiles(layout)) expect(overlap(words, tile)).toBe(false)
      for (const [a, b] of pairs(named)) expect(overlap(a, b)).toBe(false)
    })

    it('runs every arrow square and across nothing', () => {
      expect(layout.arrows.map((arrow) => arrow.flow.id)).toEqual(schematic.flows.map((flow) => flow.id))
      const blocks = layout.bands.filter((band) => band.rich).flatMap((band) => band.blocks)
      const named = layout.bands.flatMap((band) => [band.name, ...band.blocks.flatMap((block) => (block.name ? [block.name] : []))])
      for (const { points, flow } of layout.arrows) {
        points.slice(1).forEach((to, at) => expect(to.x === points[at].x || to.y === points[at].y, flow.id).toBe(true))
        for (const leg of legs(points)) {
          for (const tile of tiles(layout)) expect(overlap(leg, tile), `${flow.id} over ${tile.tile.name}`).toBe(false)
          for (const block of blocks) expect(overlap(leg, block), `${flow.id} over ${block.id}`).toBe(false)
          for (const words of named) expect(overlap(leg, inkOf(words)), `${flow.id} over ${words.lines.join(' ')}`).toBe(false)
        }
      }
    })

    it('stands the words of an arrow clear of tiles, blocks, names and each other', () => {
      const labels = layout.arrows.map((arrow) => inkOf(arrow.label))
      const blocks = layout.bands.filter((band) => band.rich).flatMap((band) => band.blocks)
      for (const [a, b] of pairs(labels)) expect(overlap(a, b)).toBe(false)
      for (const label of labels) {
        for (const thing of [...tiles(layout), ...blocks, ...layout.bands.map((band) => inkOf(band.name))]) expect(overlap(label, thing), JSON.stringify(label)).toBe(false)
        if (layout.frame) expect(overlap(label, inkOf(layout.frame.name))).toBe(false)
      }
      layout.arrows.forEach((arrow, at) => {
        for (const other of layout.arrows) {
          if (other !== arrow) for (const leg of legs(other.points)) expect(overlap(labels[at], leg), `${arrow.flow.id} under ${other.flow.id}`).toBe(false)
        }
      })
    })
  })
})

describe('the page', () => {
  const schematic = schematicOf(atlas().model, atlas().diagram)
  const shape = (aspect: number) => { const { width, height } = layoutSchematic(schematic, { aspect }); return width / height }

  it('comes out wider for a wide window than for a tall one', () => {
    expect(shape(2.2)).toBeGreaterThan(shape(1))
    expect(shape(1.6)).toBeGreaterThan(1.2)
    expect(shape(1.6)).toBeLessThan(2)
  })

  it('takes a width it is given', () => {
    expect(layoutSchematic(schematic, { width: 1400 }).width).toBe(1400)
  })

  it('gives the tiles of a plain band one width, and those of a row of blocks one width', () => {
    const layout = layoutSchematic(schematic)
    const one = (boxes: Rect[]) => new Set(boxes.map((box) => Math.round(box.width * 100)))
    for (const band of layout.bands.filter((held) => !held.rich)) expect(one(band.blocks.flatMap((block) => block.tiles)).size).toBe(1)
    const planning = layout.bands.find((band) => band.rich && band.place === 'inside')
    const top = planning?.blocks[0].y
    expect(one((planning?.blocks ?? []).filter((block) => block.y === top).flatMap((block) => block.tiles)).size).toBe(1)
  })

  it('has a key only where a fill has more than one thing to say', () => {
    expect(layoutSchematic(schematic).key.map((one) => one.phase)).toEqual(['planned', 'live'])
    const live = atlas({ elements: ATLAS_ELEMENTS.map((one) => ({ ...one, lifecycle: 'planned' as const })) })
    expect(layoutSchematic(schematicOf(live.model, live.diagram)).key).toEqual([])
  })
})
