// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What a thing on the schematic talks to: its own lines, drawn or not, and the
 * parts at their other ends. The rest recedes while a person points at it.
 */
import type { ElementId } from '../model/types'
import { bandsOf } from './types'
import type { Schematic } from './types'

export type Near = { tiles: ReadonlySet<ElementId>; flows: ReadonlySet<string> }

/** The parts an id stands for: a tile with what it holds, or all of a block, a band or an arrow. */
function partsOf(schematic: Schematic, id: string): Set<ElementId> {
  const parts = new Set<ElementId>()
  for (const band of bandsOf(schematic)) {
    for (const block of band.blocks) {
      for (const tile of block.tiles) {
        if (id === band.id || id === block.id || id === tile.id) [tile.id, ...(tile.holding ?? [])].forEach((one) => parts.add(one))
      }
    }
  }
  return parts
}

/** Nothing where it has no line at all: a picture that fades round one part would say it is cut off, which is not known. */
export function nearTo(schematic: Schematic, id: string): Near | undefined {
  const all = [...schematic.flows, ...schematic.hidden]
  const arrow = schematic.flows.find((flow) => flow.id === id)
  const parts = arrow ? new Set<ElementId>() : partsOf(schematic, id)
  const tiles = new Set(parts)
  const flows = new Set<string>()
  let any = false
  for (const flow of arrow ? [arrow] : all) {
    for (const line of flow.lines) {
      if (!arrow && !parts.has(line.sourceId) && !parts.has(line.targetId)) continue
      any = true
      flows.add(flow.id)
      tiles.add(line.sourceId).add(line.targetId)
    }
  }
  return any ? { tiles, flows } : undefined
}
