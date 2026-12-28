// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The English this module falls back on: its own slice and nobody else's, for the
 * reason `model/words.ts` gives. A caller with a language hands its translator over.
 */
import { translateFrom } from '../i18n/interpolate'
import type { StringKey, Translate } from '../i18n/strings'
import type { Lifecycle } from '../model/types'
import { EN as MODEL } from '../model/strings/en'
import type { BandPlace } from './types'
import { EN } from './strings/en'

export const SCHEMATIC_ENGLISH: Translate = translateFrom({ ...MODEL, ...EN })

/** A count in words, said as one where it is one. */
export function counted(t: Translate, one: StringKey, many: StringKey, count: number): string {
  return t(count === 1 ? one : many, { count })
}

export const flowsWord = (t: Translate, count: number) => counted(t, 'schematic.flowsOne', 'schematic.flows', count)

const COUNT_KEYS: Record<BandPlace, readonly [StringKey, StringKey]> = {
  people: ['schematic.countPeopleOne', 'schematic.countPeople'],
  above: ['schematic.countSystemsOne', 'schematic.countSystems'],
  inside: ['schematic.countPartsOne', 'schematic.countParts'],
  outside: ['schematic.countSystemsOne', 'schematic.countSystems'],
  runsOn: ['schematic.countPlatformsOne', 'schematic.countPlatforms'],
}

/** How many a band or a block holds, in the word for what it holds. */
export const holdsWord = (t: Translate, place: BandPlace, count: number) => counted(t, ...COUNT_KEYS[place], count)

export const PHASE_KEYS: Record<Lifecycle, StringKey> = {
  planned: 'schematic.phasePlanned',
  live: 'schematic.phaseLive',
  retiring: 'schematic.phaseRetiring',
  retired: 'schematic.phaseRetired',
}
