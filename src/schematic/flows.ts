// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Many lines made into few arrows.
 *
 * Two bands that stand over each other get one arrow, ending at a block where most
 * of its lines do. Two blocks of a band get one where they are neighbours. What
 * passes a band runs along the side, and only where it carries enough to be worth
 * the room. Everything else is kept as `hidden`, counted and to be asked for: an
 * arrow left out without a word would be the picture saying there is none.
 */
import type { Translate } from '../i18n/strings'
import type { DrawnLine } from './parts'
import { hasBlocks } from './types'
import type { DrawnFlow, FlowRoute, SchematicBand, SchematicFlow, SchematicLine } from './types'
import { flowsWord } from './words'

/** A line with the band and the block at each of its ends. */
export type PlacedLine = {
  line: DrawnLine
  from: { band: string; block: string }
  to: { band: string; block: string }
}

/** What share of a pair's lines must end at one block for the arrow to end there and not at its band. */
const MOST = 2 / 3
/** As many as there are sides to run along. */
const MARGINS = 2
/** From this many lines on the view, one line alone is not worth the margin. */
const BUSY = 12

/** Words this short join others and say nothing of their own. */
const SAYS_NOTHING = 3
/** How long a label may be before it says more than an arrow should. */
const TELLING = 46

/** A label that starts with one names a thing, where one that starts with a verb says what happens. */
const ARTICLES = /^(?:the|an?|de|het|een|der|die|das|eine?)\s/i

const wordsOf = (label: string) => new Set(label.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > SAYS_NOTHING))

/**
 * The label that says most of what all of them do: one that says what
 * happens before one that names a thing, the one whose words the others use too, then the fuller one, then by the alphabet so it never wavers.
 */
export function tellingLabel(labels: readonly string[]): string | undefined {
  const words = labels.map(wordsOf)
  const uses = new Map<string, number>()
  words.forEach((held) => held.forEach((word) => uses.set(word, (uses.get(word) ?? 0) + 1)))
  const said = labels.map((label, at) => ({
    label,
    names: ARTICLES.test(label) ? 1 : 0,
    shared: [...words[at]].reduce((sum, word) => sum + (uses.get(word) ?? 1) - 1, 0),
    length: label.length <= TELLING ? label.length : TELLING - label.length,
  }))
  said.sort((a, b) => a.names - b.names || b.shared - a.shared || b.length - a.length || (a.label < b.label ? -1 : 1))
  return said[0]?.label
}

/** The commonest first, each once. */
function ranked(values: readonly (string | undefined)[]): string[] {
  const held = new Map<string, number>()
  for (const value of values) if (value) held.set(value, (held.get(value) ?? 0) + 1)
  return [...held].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([value]) => value)
}

/** How many labels a hover lists before it says how many more there are. */
const LISTED = 6

function wordsFor(lines: readonly SchematicLine[], t: Translate): Pick<SchematicFlow, 'label' | 'short' | 'title'> {
  const labels = ranked(lines.map((line) => line.label))
  const protocols = ranked(lines.map((line) => line.protocol))
  const count = flowsWord(t, lines.length)
  const telling = tellingLabel(labels) ?? (lines.length < 3 ? protocols[0] : undefined)
  const listed = labels.slice(0, LISTED)
  const more = labels.length - listed.length
  return {
    label: lines.length < 3 ? telling ?? count : telling ? `${count} · ${telling}` : count,
    short: count,
    title: [
      count, ...listed, ...(more > 0 ? [t('schematic.linesMore', { count: more })] : []),
      ...(protocols.length > 0 ? [protocols.join(', ')] : []),
    ].join('\n'),
  }
}

/**
 * One arrow over these lines. `first` is the end that is read first, the upper or
 * the left one: an arrow both ways names it first, and one way starts where it starts.
 */
function flowOf(first: string, second: string, held: readonly PlacedLine[], endOf: (end: PlacedLine['from']) => string, nameOf: (id: string) => string, t: Translate): SchematicFlow {
  const lines = held.map(({ line: { relation, sourceId, targetId } }): SchematicLine => ({
    relationId: relation.id, sourceId, targetId, source: nameOf(sourceId), target: nameOf(targetId),
    ...(relation.label ? { label: relation.label } : {}),
    ...(relation.protocol ? { protocol: relation.protocol } : {}),
    ...(relation.isBidirectional ? { both: true as const } : {}),
  }))
  const two = held.some((one) => one.line.relation.isBidirectional === true)
  const on = two || held.some((one) => endOf(one.from) === first)
  const back = two || held.some((one) => endOf(one.to) === first)
  const [from, to] = on || first === second ? [first, second] : [second, first]
  return {
    id: `flow:${first}>${second}`, from, to, both: on && back && first !== second, count: lines.length,
    relationIds: lines.map((line) => line.relationId), lines, ...wordsFor(lines, t),
  }
}

type Pair = { first: string; second: string; lines: PlacedLine[] }

/** Lines by the two things they join, whichever way each runs, the pair named in reading order. */
function pairsOf(lines: readonly PlacedLine[], endOf: (end: PlacedLine['from']) => string, order: ReadonlyMap<string, number>): Pair[] {
  const pairs = new Map<string, Pair>()
  for (const line of lines) {
    const [first, second] = [endOf(line.from), endOf(line.to)].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    const key = `${first}>${second}`
    const pair = pairs.get(key) ?? { first, second, lines: [] }
    pair.lines.push(line)
    pairs.set(key, pair)
  }
  // The strongest first, and equals in reading order.
  return [...pairs.values()].sort((a, b) => b.lines.length - a.lines.length
    || (order.get(a.first) ?? 0) - (order.get(b.first) ?? 0) || (order.get(a.second) ?? 0) - (order.get(b.second) ?? 0))
}

const inBand = (line: PlacedLine, band: string) => (line.from.band === band ? line.from : line.to)

/** The block of a band most of these lines end at, where it stands on the side they come from. */
function mainBlock(band: SchematicBand, lines: readonly PlacedLine[], side: 'top' | 'bottom'): string | undefined {
  if (!hasBlocks(band)) return undefined
  const rows = band.blocks.map((block) => block.row)
  const facing = side === 'top' ? Math.min(...rows) : Math.max(...rows)
  return band.blocks.find((block) => block.row === facing
    && lines.filter((line) => inBand(line, band.id).block === block.id).length >= lines.length * MOST)?.id
}

export type FlowsFrom = {
  /** The bands a line may end in, top to bottom: the platforms are not among them. */
  bands: readonly SchematicBand[]
  lines: readonly PlacedLine[]
  nameOf: (id: string) => string
  t: Translate
}

/** How two blocks of one band stand, where an arrow can run between them without passing a third. */
function blockRoute(band: SchematicBand, a: string, b: string): FlowRoute | undefined {
  const at = new Map(band.blocks.map((block, index) => [block.id, { index, row: block.row }]))
  const [one, two] = [at.get(a), at.get(b)]
  if (!one || !two) return undefined
  if (one.row === two.row) return Math.abs(one.index - two.index) === 1 ? 'beside' : undefined
  const alone = (row: number) => band.blocks.filter((block) => block.row === row).length === 1
  return Math.abs(one.row - two.row) === 1 && (alone(one.row) || alone(two.row)) ? 'gap' : undefined
}

function insideBand({ t, nameOf, lines }: FlowsFrom, band: SchematicBand): { drawn: DrawnFlow[]; hidden: SchematicFlow[] } {
  const own = lines.filter((line) => line.from.band === band.id && line.to.band === band.id)
  const order = new Map(band.blocks.map((block, at) => [block.id, at]))
  const blockOf = (end: PlacedLine['from']) => end.block
  const drawn: DrawnFlow[] = []
  const hidden: SchematicFlow[] = []
  for (const { first, second, lines: held } of pairsOf(own, blockOf, order)) {
    const flow = flowOf(first, second, held, blockOf, nameOf, t)
    const route = first === second ? undefined : blockRoute(band, first, second)
    if (route && drawn.length < band.blocks.length) drawn.push({ ...flow, route })
    else hidden.push(flow)
  }
  return { drawn, hidden }
}

/** Two bands one over the other: one arrow, at a block on either side where most of it ends there. */
function overEachOther(from: FlowsFrom, upper: SchematicBand, lower: SchematicBand, lines: readonly PlacedLine[]): { drawn: DrawnFlow[]; hidden: SchematicFlow[] } {
  const above = mainBlock(upper, lines, 'bottom')
  const kept = above ? lines.filter((line) => inBand(line, upper.id).block === above) : lines
  const below = mainBlock(lower, kept, 'top')
  const said = new Set(below ? kept.filter((line) => inBand(line, lower.id).block === below) : kept)
  const rest = lines.filter((line) => !said.has(line))
  const [first, second] = [above ?? upper.id, below ?? lower.id]
  const endOf = (end: PlacedLine['from']) => (end.band === upper.id ? first : second)
  const bandOfEnd = (end: PlacedLine['from']) => end.band
  return {
    drawn: [{ ...flowOf(first, second, [...said], endOf, from.nameOf, from.t), route: 'gap' }],
    hidden: rest.length > 0 ? [flowOf(upper.id, lower.id, rest, bandOfEnd, from.nameOf, from.t)] : [],
  }
}

export function flowsOf(from: FlowsFrom): { flows: DrawnFlow[]; hidden: SchematicFlow[] } {
  const { bands, lines, nameOf, t } = from
  const order = new Map(bands.map((band, at) => [band.id, at]))
  const flows: DrawnFlow[] = []
  const hidden: SchematicFlow[] = []
  const add = (made: { drawn: DrawnFlow[]; hidden: SchematicFlow[] }) => { flows.push(...made.drawn); hidden.push(...made.hidden) }
  const bandOfEnd = (end: PlacedLine['from']) => end.band
  let margins = 0
  for (const pair of pairsOf(lines.filter((line) => line.from.band !== line.to.band), bandOfEnd, order)) {
    const [at, to] = [order.get(pair.first) ?? 0, order.get(pair.second) ?? 0]
    if (to - at === 1) {
      add(overEachOther(from, bands[at], bands[to], pair.lines))
      continue
    }
    const flow = flowOf(pair.first, pair.second, pair.lines, bandOfEnd, nameOf, t)
    if (margins < MARGINS && (pair.lines.length > 1 || lines.length < BUSY)) {
      margins += 1
      flows.push({ ...flow, route: 'margin' })
    } else hidden.push(flow)
  }
  bands.forEach((band) => add(insideBand(from, band)))
  return { flows, hidden }
}
