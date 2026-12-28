// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { connection, element } from '../model/testFixtures'
import { DE } from './strings/de'
import { translateFrom } from '../i18n/interpolate'
import { schematicOf } from './schematic'
import { layoutSchematic } from './schematicLayout'
import { ATLAS_ELEMENTS, ATLAS_RELATIONS, atlas, landscape, modelOf } from './testing/atlas'
import { bandsOf, hasBlocks, tilesOf } from './types'
import type { Schematic } from './types'

const read = (made = atlas(), options = {}) => schematicOf(made.model, made.diagram, options)
const names = (schematic: Schematic) => bandsOf(schematic).map((band) => band.name)
const said = (schematic: Schematic) => schematic.flows.map((flow) => `${flow.from} ${flow.both ? '<>' : '>'} ${flow.to} ${flow.count}`)
const band = (schematic: Schematic, name: string) => bandsOf(schematic).find((one) => one.name === name)

describe('a container view as a schematic', () => {
  it('reads bands and blocks from the categories, between the people and what is outside', () => {
    const schematic = read()
    expect(names(schematic)).toEqual(['People', 'Screens', 'Services', 'Planning', 'Data in', 'Works with'])
    expect(schematic.subject).toEqual({ id: 'atlas', name: 'Atlas' })
    expect(schematic.about).toBe('Plans which bus drives which line.')
    const planning = band(schematic, 'Planning')
    expect(new Set(planning?.blocks.map((block) => block.name))).toEqual(new Set(['Forecast', 'Solving', 'History', 'Network']))
    expect(schematic.bands.map(hasBlocks)).toEqual([false, false, true, false])
  })

  it('gives the block the others lean on a row of its own, on the side it reads from', () => {
    const planning = band(read(), 'Planning')
    const last = Math.max(...(planning?.blocks.map((block) => block.row) ?? []))
    expect(planning?.blocks.filter((block) => block.row === last).map((block) => block.name)).toEqual(['Network'])
    expect(planning?.blocks.filter((block) => block.row === 0)).toHaveLength(3)
  })

  it('answers the same for the same view, however its members are listed', () => {
    const { model, diagram } = atlas()
    const turned = { ...diagram, members: [...(diagram.members ?? [])].reverse() }
    expect(schematicOf(model, turned)).toEqual(schematicOf(model, diagram))
    const shuffled = { ...model, relations: [...model.relations].reverse() }
    expect(said(schematicOf(shuffled, diagram)).sort()).toEqual(said(schematicOf(model, diagram)).sort())
  })

  it('counts every line the view draws once, drawn or not', () => {
    const schematic = read()
    const ids = [...schematic.flows, ...schematic.hidden].flatMap((flow) => flow.relationIds)
    expect(new Set(ids).size).toBe(ids.length)
    // Every flow but the interface that lands on a part of it, which is drawn where it lands.
    expect([...ids].sort()).toEqual(ATLAS_RELATIONS.map((one) => one.id).filter((id) => id !== 'face').sort())
  })

  it('draws one arrow between two bands, with two heads where it runs both ways', () => {
    const schematic = read()
    const talk = schematic.flows.find((flow) => flow.from === 'band:Screens')
    expect(talk).toMatchObject({ to: 'band:Services', both: true, count: 3, route: 'gap' })
    expect(schematic.flows.filter((flow) => flow.from === 'people' && flow.route === 'gap')).toHaveLength(1)
  })

  it('ends an arrow at the block most of its lines end at', () => {
    const schematic = read()
    expect(said(schematic)).toContain('band:Services > block:band:Planning/Solving 2')
    expect(said(schematic)).toContain('band:Data in > block:band:Planning/Network 2')
  })

  it('runs what passes a band down the side, and hides one line alone', () => {
    const margins = read().flows.filter((flow) => flow.route === 'margin')
    expect(margins.map((flow) => [flow.from, flow.to, flow.count])).toEqual([['people', 'band:Planning', 2]])
    // Another application's part stands at that application, and its one line passes two bands.
    expect(read().hidden.some((flow) => flow.relationIds.includes('payslip-api'))).toBe(true)
  })

  it('takes a line to the edge of the system to the band nearest its other end', () => {
    const relations = [connection('up', 'planner', 'atlas', { label: 'asks' }), connection('down', 'atlas', 'traffic', { label: 'tells' }), connection('in', 'web', 'store')]
    const schematic = read(atlas({ relations }))
    const [first, last] = [schematic.bands[0].id, schematic.bands[schematic.bands.length - 1].id]
    expect(said(schematic)).toEqual(expect.arrayContaining([`people > ${first} 1`, `${last} > block:outside/City systems 1`]))
  })

  it('files parts nobody gave a category under Other, last', () => {
    const elements = [...ATLAS_ELEMENTS, element('stray', { kind: 'component', parentId: 'atlas', name: 'Stray' })]
    const made = atlas({ elements, view: { members: elements.filter((one) => one.id !== 'payslip').map((one) => ({ id: one.id })) } })
    const schematic = schematicOf(made.model, made.diagram)
    expect(schematic.bands[schematic.bands.length - 1]).toMatchObject({ name: 'Other' })
    expect(schematicOf(made.model, made.diagram, { t: translateFrom(DE) }).bands.at(-1)?.name).toBe('Sonstige')
  })

  it('shows the day asked for: what is gone is not there, nor a line out of its days', () => {
    const elements = ATLAS_ELEMENTS.map((one) => (one.id === 'notices' ? { ...one, lifecycle: 'live' as const, lifecycleDates: { retiring: '2030-01-01', retired: '2031-01-01' } } : one))
    const relations = ATLAS_RELATIONS.map((one) => (one.id === 'web-api' ? { ...one, validUntil: '2030-06-30' } : one))
    const made = atlas({ elements, relations })
    const ids = (day: string) => tilesOf(schematicOf(made.model, made.diagram, { day }).bands[1]).map((tile) => [tile.id, tile.phase])
    expect(ids('2029-01-01')).toContainEqual(['notices', 'live'])
    expect(ids('2030-03-01')).toContainEqual(['notices', 'retiring'])
    const after = schematicOf(made.model, made.diagram, { day: '2031-02-01' })
    expect(bandsOf(after).flatMap(tilesOf).map((tile) => tile.id)).not.toContain('notices')
    expect([...after.flows, ...after.hidden].flatMap((flow) => flow.relationIds)).not.toContain('web-api')
    // The view's own day where none is asked for.
    expect(schematicOf(made.model, { ...made.diagram, asOf: '2031-02-01' })).toEqual(after)
  })

  it('says a system nobody has taken apart as its one part, with no frame round it', () => {
    const { model, diagram } = atlas({ elements: ATLAS_ELEMENTS.filter((one) => one.parentId !== 'atlas'), relations: [connection('up', 'planner', 'atlas')] })
    const schematic = schematicOf(model, diagram)
    expect(schematic.subject).toBeUndefined()
    expect(schematic.bands.flatMap(tilesOf).map((tile) => tile.id)).toEqual(['atlas'])
    expect(said(schematic)).toEqual(['people > band:landscape 1'])
  })

  it('knows the parts of a component as it knows those of an application', () => {
    const inner = [element('cost', { kind: 'component', parentId: 'solver', name: 'Cost function', category: 'Search' })]
    const diagram = { id: 'deep', kind: 'container' as const, name: 'Solver', applicationElementId: 'solver', members: ['solver', 'cost', 'forecast'].map((id) => ({ id })) }
    const model = modelOf([...ATLAS_ELEMENTS, ...inner], [connection('deep', 'cost', 'forecast')], [diagram])
    const schematic = schematicOf(model, diagram)
    expect(schematic.subject?.name).toBe('Timetable solver')
    expect(said(schematic)).toEqual(['band:Search > outside 1'])
  })

  it('files another application\'s parts under that application, and not under its layers', () => {
    const theirs = ['Ingest', 'Routes', 'Charts'].map((category) => element(category, { kind: 'component', parentId: 'payroll', category }))
    const made = atlas({ elements: [...ATLAS_ELEMENTS, ...theirs] })
    const members = [...(made.diagram.members ?? []).filter((one) => one.id !== 'payroll'), ...theirs.map(({ id }) => ({ id }))]
    const blocks = schematicOf(made.model, { ...made.diagram, members }).outside?.blocks ?? []
    expect(blocks.map((block) => block.name)).toEqual(['City systems', 'Payroll'])
  })
})

describe('a landscape as a schematic', () => {
  it('has the channels over the applications, its groups as blocks, and no frame', () => {
    const schematic = read(landscape())
    expect(schematic.subject).toBeUndefined()
    expect(names(schematic)).toEqual(['People', 'Input channels', 'Applications', 'Outside systems', 'Runs on'])
    expect(new Set(schematic.bands[1].blocks.map((block) => block.name))).toEqual(new Set(['Planning', 'Operations', 'Money', 'Master data']))
    expect(schematic.phases).toEqual(['live', 'retiring'])
  })

  it('takes the categories where nobody drew a group', () => {
    expect(read(landscape(false)).bands[1].blocks.map((block) => block.name).sort()).toEqual(['Master data', 'Money', 'Operations', 'Planning'])
  })

  it('says a platform that holds others once, with how many are in it', () => {
    const { runsOn } = read(landscape())
    expect(runsOn && tilesOf(runsOn).map((tile) => [tile.name, tile.holding])).toEqual([['Cloud account', ['cluster']]])
  })

  it('about one application is the inside of that application, with who and what is round it', () => {
    const { model, diagram: inside } = atlas()
    const diagram = {
      id: 'around', kind: 'layer7' as const, name: 'Atlas and round it', geometry: { nodes: [] },
      members: [
        { id: 'atlas', zone: 'landscape' as const }, { id: 'planner', zone: 'actors' as const }, { id: 'auditor', zone: 'actors' as const },
        { id: 'traffic', zone: 'externalSystems' as const }, { id: 'cloud', zone: 'management' as const },
      ],
    }
    const extra = [element('auditor', { kind: 'actor', name: 'Auditor' }), element('cloud', { kind: 'platform', name: 'Cloud account' })]
    const schematic = schematicOf(modelOf([...model.elements, ...extra], model.relations, [diagram, inside]), diagram)
    expect(schematic.title).toBe('Atlas and round it')
    expect(schematic.subject?.id).toBe('atlas')
    expect(names(schematic)).toEqual(['People', 'Screens', 'Services', 'Planning', 'Data in', 'Works with', 'Runs on'])
    expect(schematic.people && tilesOf(schematic.people).map((tile) => tile.name)).toContain('Auditor')
  })

  it('opens the application that has a view of its own', () => {
    const { model, diagram } = landscape()
    const inner = { id: 'inner', kind: 'container' as const, name: 'Sales, inside', applicationElementId: 'sales', members: [{ id: 'sales' }] }
    const tiles = schematicOf({ ...model, diagrams: [diagram, inner] }, diagram).bands.flatMap(tilesOf)
    expect(tiles.filter((tile) => tile.opens).map((tile) => tile.id)).toEqual(['sales'])
  })

  it('is empty for an empty view', () => {
    const schematic = schematicOf(modelOf([], [], []), { id: 'none', kind: 'layer7', name: 'Nothing', members: [] })
    expect(bandsOf(schematic)).toEqual([])
    expect(schematic.flows).toEqual([])
  })
})

describe('a system that says where its layers stand', () => {
  const places = [
    { name: 'Services', row: 0 }, { name: 'Screens', row: 0 }, { name: 'Planning', row: 1 }, { name: 'Data in', row: 2 }, { name: 'Unused', row: 3 },
    { name: 'Planning > Network', row: 0 }, { name: 'Planning > Forecast', row: 1 }, { name: 'Planning > Solving', row: 1 }, { name: 'Planning > History', row: 1 },
  ]
  const placed = (extra: typeof ATLAS_ELEMENTS = []) => atlas({
    elements: [...ATLAS_ELEMENTS.map((one) => (one.id === 'atlas' ? { ...one, categories: places } : one)), ...extra],
    ...(extra.length > 0 ? { view: { members: [...ATLAS_ELEMENTS.filter((one) => one.id !== 'payslip'), ...extra].map((one) => ({ id: one.id })) } } : {}),
  })

  it('stands them there: a row of its own, or side by side in one, and leaves out what holds nothing', () => {
    const schematic = read(placed())
    expect(names(schematic)).toEqual(['People', '', 'Planning', 'Data in', 'Works with'])
    expect(schematic.bands[0].blocks.map((block) => [block.name, block.row])).toEqual([['Services', 0], ['Screens', 0]])
    expect(band(schematic, 'Planning')?.blocks.map((block) => [block.name, block.row])).toEqual([['Network', 0], ['Forecast', 1], ['Solving', 1], ['History', 1]])
  })

  it('still counts every line once, and lays both out clear of each other at every level', () => {
    const schematic = read(placed())
    const ids = [...schematic.flows, ...schematic.hidden].flatMap((flow) => flow.relationIds)
    expect([...ids].sort()).toEqual(ATLAS_RELATIONS.map((one) => one.id).filter((id) => id !== 'face').sort())
    for (const level of [1, 2, 3] as const) {
      const [services, screens] = layoutSchematic(schematic, { level }).bands.find((one) => one.id === schematic.bands[0].id)!.blocks
      expect(services.y).toBe(screens.y)
      expect(services.x + services.width).toBeLessThan(screens.x)
    }
  })

  it('has a place for the parts that say no layer, and for those that name one and no block', () => {
    const loose = [element('odd', { kind: 'component', parentId: 'atlas', name: 'Odd one' }), element('plain', { kind: 'component', parentId: 'atlas', name: 'Plain', category: 'Planning' })]
    const schematic = read(placed(loose))
    expect(band(schematic, 'Other')?.blocks.flatMap((block) => block.tiles.map((tile) => tile.name))).toEqual(['Odd one'])
    expect(band(schematic, 'Planning')?.blocks.at(-1)).toMatchObject({ name: 'Other', row: 2 })
  })
})
