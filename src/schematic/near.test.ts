// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { nearTo } from './near'
import { schematicOf } from './schematic'
import { atlas, landscape } from './testing/atlas'

const { model, diagram } = atlas()
const schematic = schematicOf(model, diagram)

describe('what a part talks to', () => {
  it('is itself, the parts at the other ends, and the arrows that carry it, drawn or not', () => {
    const near = nearTo(schematic, 'archive')
    expect([...(near?.tiles ?? [])].sort()).toEqual(['archive', 'solver', 'stops'])
    const carrying = [...schematic.flows, ...schematic.hidden].filter((flow) => flow.lines.some((line) => line.sourceId === 'archive' || line.targetId === 'archive'))
    expect([...(near?.flows ?? [])].sort()).toEqual(carrying.map((flow) => flow.id).sort())
  })

  it('is all of a block or a band, for its name', () => {
    expect(nearTo(schematic, 'band:Screens')?.tiles).toEqual(new Set(['web', 'app', 'planner', 'driver', 'api', 'notices']))
    expect(nearTo(schematic, 'block:band:Planning/History')?.tiles).toEqual(nearTo(schematic, 'archive')?.tiles)
  })

  it('is only the ends of its own lines, for an arrow', () => {
    const flow = schematic.flows.find((one) => one.to === 'block:band:Planning/Network' && one.from === 'band:Data in')
    const near = nearTo(schematic, flow?.id ?? '')
    expect(near).toEqual({ tiles: new Set(['loader', 'stops', 'roads']), flows: new Set([flow?.id]) })
  })

  it('is nothing where no line is known, so nothing recedes', () => {
    const land = landscape()
    expect(nearTo(schematicOf(land.model, land.diagram), 'cloud')).toBeUndefined()
    expect(nearTo(schematic, 'nobody')).toBeUndefined()
  })
})
