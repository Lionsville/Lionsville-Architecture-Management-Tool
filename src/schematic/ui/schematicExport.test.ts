// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../../widgets/kit/oklch'
import { coloursOf } from '../../widgets/kit/tokens'
import type { ColourToken, Mode } from '../../widgets/kit/tokens'
import { LIFECYCLE_ORDER } from '../../model/lifecycle'
import { schematicOf } from '../schematic'
import { layoutSchematic } from '../schematicLayout'
import { ATLAS_ELEMENTS, atlas, landscape } from '../testing/atlas'
import type { BandPlace } from '../types'
import { BAND_FILL, inkIn, inkVar, PAGE_PAINT, tilePaint } from './paint'
import { schematicSvg } from './schematicExport'
import { arrowPath, headAt } from './shapes'

const drawn = (made = atlas(), mode: Mode = 'light', level: 1 | 2 | 3 = 2) => {
  const schematic = schematicOf(made.model, made.diagram)
  return { schematic, svg: schematicSvg(schematic, layoutSchematic(schematic, { level }), mode) }
}

describe('a schematic as a picture', () => {
  it('is one SVG that needs nothing else, with every part and arrow on it', () => {
    const { schematic, svg } = drawn()
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ')).toBe(true)
    expect(svg).not.toMatch(/var\(|undefined|NaN|href=/)
    for (const id of ['planner', 'web', 'solver', 'traffic']) expect(svg).toContain(`data-element="${id}"`)
    for (const flow of schematic.flows) expect(svg).toContain(`data-flow="${flow.id.replaceAll('>', '&gt;')}"`)
    // Balanced, so what opens it can read it.
    for (const tag of ['g', 'text', 'svg', 'title']) expect(svg.split(`<${tag}`).length - svg.split(`</${tag}>`).length, tag).toBe(0)
  })

  it('writes a name as text, whatever is in it', () => {
    const elements = ATLAS_ELEMENTS.map((one) => (one.id === 'web' ? { ...one, name: 'R&D <screen> "one"\u0007' } : one))
    const { svg } = drawn(atlas({ elements }))
    expect(svg).toContain('<title>R&amp;D &lt;screen&gt; &quot;one&quot;</title>')
    expect(svg).not.toContain('<screen>')
  })

  it('is drawn in the colours of its mode, and an accent of its own where there is one', () => {
    expect(drawn(atlas(), 'light').svg).toContain(coloursOf('light')['canvas-ground'])
    expect(drawn(atlas(), 'dark').svg).toContain(coloursOf('dark')['canvas-ground'])
    const { schematic } = drawn()
    const own = { light: { accent: '#4b2a7b' }, dark: {} } as const
    expect(schematicSvg(schematic, layoutSchematic(schematic), 'light', own)).toContain('#4b2a7b')
  })

  it('says what each part is at the last level, and counts at the first', () => {
    expect(drawn(atlas(), 'light', 3).svg).toContain('Tries timetables.')
    expect(drawn(atlas(), 'light', 3).svg).toContain('[Phone]')
    expect(drawn(atlas(), 'light', 1).svg).toContain('3 parts')
    expect(drawn(atlas(), 'light', 1).svg).not.toContain('data-element')
    expect(drawn(landscape(), 'light', 2).svg).toContain('Cloud account (1)')
  })
})

describe('the paint', () => {
  const PLACES: BandPlace[] = ['people', 'above', 'inside', 'outside', 'runsOn']

  it.each(['light', 'dark'] as const)('reads in the %s theme: every word on what it stands on', (mode) => {
    const colours = coloursOf(mode)
    const reads = (ink: ColourToken, ground: ColourToken) => expect(contrastRatio(colours[ink], colours[ground]), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5)
    for (const place of PLACES) {
      reads(PAGE_PAINT.bandName, BAND_FILL[place])
      reads(PAGE_PAINT.count, BAND_FILL[place])
      reads(PAGE_PAINT.arrowLabel, BAND_FILL[place])
      for (const phase of LIFECYCLE_ORDER) {
        for (const several of [true, false]) {
          const paint = tilePaint(place, phase, several)
          reads(inkIn(paint.ink, mode), inkIn(paint.fill, mode))
        }
      }
    }
    for (const ground of [PAGE_PAINT.ground, PAGE_PAINT.frame] as const) for (const ink of [PAGE_PAINT.title, PAGE_PAINT.about, PAGE_PAINT.frameName, PAGE_PAINT.arrowLabel] as const) reads(ink, ground)
    // An arrow and the edge of the system are looked at, not read.
    for (const ground of [PAGE_PAINT.ground, PAGE_PAINT.frame, BAND_FILL.inside] as const) {
      for (const line of [PAGE_PAINT.arrow, PAGE_PAINT.frameEdge] as const) expect(contrastRatio(colours[line], colours[ground])).toBeGreaterThanOrEqual(3)
    }
  })

  it('names one token, or one for each mode', () => {
    expect(inkVar('ink')).toBe('var(--ink)')
    expect(inkVar({ light: 'accent', dark: 'accent-soft' })).toBe('light-dark(var(--accent), var(--accent-soft))')
  })

  it('has the shape of an arrow from its points', () => {
    expect(arrowPath([{ x: 0, y: 0 }, { x: 0, y: 50 }])).toBe('M0 0L0 50')
    expect(arrowPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 40, y: 50 }])).toBe('M0 0L0 42Q0 50 8 50L40 50')
    // Two bands level with each other leave a leg of no length, and no corner to ease.
    expect(arrowPath([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 9, y: 0 }])).not.toContain('NaN')
    expect(headAt({ x: 0, y: 0 }, { x: 0, y: 5 }).angle).toBe(90)
  })
})
