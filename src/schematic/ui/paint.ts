// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What each part of a schematic is painted in, as the kit's tokens and never a
 * colour: said once, read by the page as custom properties and by the exported
 * picture as values. The people and what is outside wear one soft colour, the
 * subject the accent, and a tile's fill says its phase where there are several.
 */
import type { Lifecycle } from '../../model/types'
import type { ColourToken, Mode } from '../../widgets/kit/tokens'
import type { BandPlace } from '../types'

/** One token, or one for each mode where the same one is quiet in one and glares in the other. */
export type Ink = ColourToken | { light: ColourToken; dark: ColourToken }
export type Paint = { fill: Ink; edge: Ink; ink: Ink; dashed?: true }

export const inkIn = (ink: Ink, mode: Mode): ColourToken => (typeof ink === 'string' ? ink : ink[mode])
/** As CSS reads it: the page's `color-scheme` says which of two. */
export const inkVar = (ink: Ink): string => (typeof ink === 'string' ? `var(--${ink})` : `light-dark(var(--${ink.light}), var(--${ink.dark}))`)

export const PAGE_PAINT = {
  ground: 'canvas-ground', title: 'ink', about: 'ink-2',
  frame: 'surface', frameEdge: 'accent', frameName: 'accent',
  bandName: 'ink', count: 'ink-2', block: 'surface', blockEdge: 'line-strong', blockName: 'ink',
  arrow: 'line-ink', arrowLabel: 'ink-2', key: 'ink-2',
} as const satisfies Record<string, ColourToken>

export const BAND_FILL: Record<BandPlace, ColourToken> = {
  people: 'cat-5-soft', outside: 'cat-5-soft', above: 'crosshair', inside: 'crosshair', runsOn: 'surface-2',
}

/** A solid accent on paper; at night its soft shade with the accent round it, since forty bright tiles are a lamp. */
const WHOLE: Paint = { fill: { light: 'accent', dark: 'accent-soft' }, edge: 'accent', ink: { light: 'on-accent', dark: 'ink' } }

const BY_PHASE: Record<Lifecycle, Paint> = {
  live: WHOLE,
  planned: { fill: 'surface', edge: 'accent', ink: 'ink', dashed: true },
  retiring: { fill: 'life-retiring-soft', edge: 'life-retiring', ink: 'ink' },
  retired: { fill: 'life-gone-soft', edge: 'life-gone', ink: 'ink-2' },
}

/** The key's swatch is the tile itself, so it is painted from the same table. */
export const phasePaint = (phase: Lifecycle): Paint => BY_PHASE[phase]

/** `several` is whether the parts are in more than one phase: where all are in one, a fill for it would say nothing. */
export function tilePaint(place: BandPlace, phase: Lifecycle, several: boolean): Paint {
  if (place === 'runsOn') return { fill: 'surface', edge: 'line-strong', ink: 'ink' }
  if (place === 'people' || place === 'outside') {
    return { fill: 'card-surface', edge: 'cat-5', ink: 'ink', ...(place === 'outside' && phase === 'planned' ? { dashed: true as const } : {}) }
  }
  return several ? BY_PHASE[phase] : WHOLE
}
