// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Which order things stand in: the one a cost says is the shortest and runs the
 * right way. Every order is tried while there are few, and a greedy start is
 * improved by moving one thing at a time where there are many, so the same input
 * always gives the same picture.
 */

/** How many are still tried every way: 5,040 orders. */
const TRIED_WHOLE = 7

/** The cheapest order of `ids`, the first of equals in the order they were handed over. */
export function bestOrder(ids: readonly string[], cost: (order: readonly string[]) => number): string[] {
  if (ids.length < 2) return [...ids]
  return ids.length <= TRIED_WHOLE ? everyOrder(ids, cost) : improved(ids, cost)
}

function everyOrder(ids: readonly string[], cost: (order: readonly string[]) => number): string[] {
  let best = [...ids]
  let least = cost(best)
  const walk = (held: string[], rest: readonly string[]) => {
    if (rest.length === 0) {
      const now = cost(held)
      if (now < least - 1e-9) { best = [...held]; least = now }
      return
    }
    rest.forEach((id, at) => walk([...held, id], rest.filter((_, other) => other !== at)))
  }
  walk([], ids)
  return best
}

function improved(ids: readonly string[], cost: (order: readonly string[]) => number): string[] {
  let best = [...ids]
  let least = cost(best)
  // Each pass moves every one to its best place; it ends when nothing moves, and never runs for ever.
  for (let pass = 0; pass < ids.length; pass += 1) {
    const before = least
    for (const id of ids) {
      const without = best.filter((other) => other !== id)
      for (let at = 0; at <= without.length; at += 1) {
        const tried = [...without.slice(0, at), id, ...without.slice(at)]
        const now = cost(tried)
        if (now < least - 1e-9) { best = tried; least = now }
      }
    }
    if (least >= before - 1e-9) break
  }
  return best
}

/** How many lines run from one to another, by the two ids. */
export type Links = ReadonlyMap<string, ReadonlyMap<string, number>>

export function linksOf(pairs: Iterable<readonly [from: string, to: string]>): Links {
  const links = new Map<string, Map<string, number>>()
  for (const [from, to] of pairs) {
    const row = links.get(from) ?? new Map<string, number>()
    row.set(to, (row.get(to) ?? 0) + 1)
    links.set(from, row)
  }
  return links
}

export const linkCount = (links: Links, from: string, to: string): number => links.get(from)?.get(to) ?? 0

/** What a line costs for each step past its neighbour, by where it comes from and goes. */
const PAST_FROM_PEOPLE = 3
const PAST_TO_OUTSIDE = 2
/** A system that calls in may be a channel as much as a source, so it says little about where the band stands. */
const PAST_FROM_OUTSIDE = 0.5
const PAST_A_BAND = 1.5
/** And for running up: a caller stands over what it calls. */
const UPWARD = 1.5

/**
 * The bands inside a system, top to bottom: what people use at the top, what
 * reaches outside at the foot, and between them a caller over what it calls.
 */
export function orderBands(ids: readonly string[], links: Links, people: string | undefined, outside: string | undefined): string[] {
  return bestOrder(ids, (order) => {
    let cost = 0
    order.forEach((id, at) => {
      if (people !== undefined) {
        cost += at * PAST_FROM_PEOPLE * (linkCount(links, people, id) + linkCount(links, id, people))
      }
      if (outside !== undefined) {
        const past = order.length - 1 - at
        cost += past * (PAST_TO_OUTSIDE * linkCount(links, id, outside) + PAST_FROM_OUTSIDE * linkCount(links, outside, id))
      }
      for (let below = at + 1; below < order.length; below += 1) {
        const down = linkCount(links, id, order[below])
        const up = linkCount(links, order[below], id)
        cost += (below - at - 1) * PAST_A_BAND * (down + up) + UPWARD * up
      }
    })
    return cost
  })
}

/** And for running leftwards, where a row reads left to right. */
const LEFTWARD = 1.5

/** The blocks of one row, left to right: neighbours that talk side by side, and the talk running rightwards. */
export function orderRow(ids: readonly string[], links: Links): string[] {
  return bestOrder(ids, (order) => {
    let cost = 0
    for (let left = 0; left < order.length; left += 1) {
      for (let right = left + 1; right < order.length; right += 1) {
        const on = linkCount(links, order[left], order[right])
        const back = linkCount(links, order[right], order[left])
        cost += (right - left - 1) * (on + back) + LEFTWARD * back
      }
    }
    return cost
  })
}

/** Parts in the order their own lines run, the first that starts them; a loop is broken by the order handed over. */
export function inFlowOrder(ids: readonly string[], links: Links): string[] {
  const left = [...ids]
  const order: string[] = []
  while (left.length > 0) {
    const free = left.findIndex((id) => left.every((other) => other === id || linkCount(links, other, id) === 0))
    order.push(...left.splice(Math.max(free, 0), 1))
  }
  return order
}
