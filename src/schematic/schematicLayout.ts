// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * Where everything on a schematic goes: a rectangle for each band, block, tile and
 * word, and a path for each arrow. Pure arithmetic over `schematicOf`'s answer.
 *
 * Bands take the whole width, one under the other, with their name in one column
 * at the left. Blocks share a row by how many tiles they hold. Arrows run where
 * nothing else is: in the room between two bands or two blocks, and in a margin
 * along the side, so none can cross a tile. The page is as wide as comes closest
 * to the shape asked for.
 */
import type { Translate } from '../i18n/strings'
import type { ElementId, Lifecycle, Point, Rect } from '../model/types'
import { arrowsOf, BESIDE_ROOM, GAP, MARGIN } from './arrows'
import type { ArrowBox } from './arrows'
import { clipped, textWidth, widestWord, wrapped } from './text'
import { bandsOf, hasBlocks } from './types'
import type { BandPlace, Schematic, SchematicBand, SchematicBlock, SchematicLevel, SchematicTile } from './types'
import { holdsWord, PHASE_KEYS, SCHEMATIC_ENGLISH } from './words'

export type { ArrowBox, Point, Rect }

export type TextBox = Rect & { lines: string[]; size: number }

export type TileBox = Rect & { tile: SchematicTile; name: TextBox; technology?: TextBox; about?: TextBox }
export type BlockBox = Rect & { id: string; name?: TextBox; count?: TextBox; tiles: TileBox[] }
export type BandBox = Rect & { id: string; place: BandPlace; name: TextBox; count?: TextBox; /** Its blocks are panels of their own. */ rich: boolean; blocks: BlockBox[] }
export type KeyBox = Rect & { phase: Lifecycle; swatch: Rect; name: TextBox }

export type SchematicLayout = {
  level: SchematicLevel
  width: number
  height: number
  title: TextBox
  about?: TextBox
  frame?: Rect & { name: TextBox }
  bands: BandBox[]
  arrows: ArrowBox[]
  /** What a tile's fill says, where there is more than one thing for it to say. */
  key: KeyBox[]
}

export type LayoutOptions = {
  level?: SchematicLevel
  /** Width over height. */
  aspect?: number
  /** One width and no other, for a page of a size. */
  width?: number
  t?: Translate
}

/** Type sizes in the page's own units, which a window or a sheet scales as a whole. */
export const TYPE = { title: 34, about: 19, frame: 24, band: 21, block: 18, tile: 18, detail: 15, label: 16, key: 16 } as const
const LINE = 1.25

const PAGE = 32
const WIDTHS = [1000, 1150, 1300, 1500, 1700, 1900, 2150, 2450, 2800, 3200]
const ASPECT = 1.6
/** What a page pays for being wide: seen whole in the same window, its words come out smaller. */
const WIDE = 0.3

const FRAME_HEAD = 46
const FRAME_FOOT = 20
const FRAME_SIDE = 24
/** Room between two bands with nothing running between them. */
const CLOSE = 18

const NAME_COLUMN = 206
const BAND_PAD = 12
const BLOCK_PAD = 12
const TILE_GAP = 10
const BLOCK_GAP = 18
const TILE_LEAST: Record<SchematicLevel, number> = { 1: 120, 2: 178, 3: 250 }
const TILE_PAD = 12
/** What the mark of a view under a tile takes at its right. */
const OPENS_ROOM = 14

const lineHeight = (size: number) => Math.round(size * LINE)

function textBox(x: number, y: number, width: number, lines: string[], size: number): TextBox {
  return { x, y, width, height: lines.length * lineHeight(size), lines, size }
}

type Context = { level: SchematicLevel; t: Translate; schematic: Schematic }

// ── tiles ────────────────────────────────────────────────────────────────

type TileText = { name: string[]; technology: string[]; about: string[] }

function tileText(tile: SchematicTile, width: number, level: SchematicLevel): TileText {
  const room = width - 2 * TILE_PAD - (tile.opens ? 2 * OPENS_ROOM : 0)
  const name = wrapped(tileName(tile), room, TYPE.tile)
  if (level < 3) return { name, technology: [], about: [] }
  const full = width - 2 * TILE_PAD
  return {
    name,
    technology: tile.technology ? [bracketed(tile.technology, full)] : [],
    about: tile.about ? clipped(tile.about, full, TYPE.detail, 3) : [],
  }
}

/** What it is made with, in the brackets a container diagram says it in, whole however little fits. */
function bracketed(technology: string, width: number): string {
  return `[${clipped(technology, width - textWidth('[]', TYPE.detail), TYPE.detail, 1)[0]}]`
}

/** A platform that holds others says how many, since they are not drawn. */
export function tileName(tile: SchematicTile): string {
  return tile.holding ? `${tile.name} (${tile.holding.length})` : tile.name
}

function heightOf(text: TileText): number {
  const detail = text.technology.length + text.about.length
  return text.name.length * lineHeight(TYPE.tile) + (detail > 0 ? detail * lineHeight(TYPE.detail) + 4 : 0) + 2 * TILE_PAD
}

const leastTile = (tiles: readonly SchematicTile[], level: SchematicLevel) => Math.max(
  TILE_LEAST[level], ...tiles.map((tile) => widestWord(tile.name, TYPE.tile) + 2 * TILE_PAD + (tile.opens ? 2 * OPENS_ROOM : 0)),
)

/** How tall one row of this grid is: every tile of it as tall as the tallest says. */
function tallest(tiles: readonly SchematicTile[], width: number, { level }: Context): number {
  return Math.max(TYPE.tile * 2.5, ...tiles.map((tile) => heightOf(tileText(tile, width, level))))
}

function tileBox(tile: SchematicTile, at: Rect, { level }: Context): TileBox {
  const text = tileText(tile, at.width, level)
  const x = at.x + TILE_PAD
  const width = at.width - 2 * TILE_PAD
  if (level < 3) {
    const height = text.name.length * lineHeight(TYPE.tile)
    return { ...at, tile, name: textBox(x, at.y + (at.height - height) / 2, width, text.name, TYPE.tile) }
  }
  const name = textBox(x, at.y + TILE_PAD, width, text.name, TYPE.tile)
  const technology = textBox(x, name.y + name.height + 2, width, text.technology, TYPE.detail)
  const about = textBox(x, technology.y + technology.height + 2, width, text.about, TYPE.detail)
  return {
    ...at, tile, name,
    ...(text.technology.length > 0 ? { technology } : {}),
    ...(text.about.length > 0 ? { about } : {}),
  }
}

function grid(tiles: readonly SchematicTile[], columns: number, x: number, y: number, tileWidth: number, tileHeight: number, context: Context): TileBox[] {
  return tiles.map((tile, at) => tileBox(tile, {
    x: x + (at % columns) * (tileWidth + TILE_GAP), y: y + Math.floor(at / columns) * (tileHeight + TILE_GAP), width: tileWidth, height: tileHeight,
  }, context))
}

const gridHeight = (rows: number, tileHeight: number) => rows * tileHeight + (rows - 1) * TILE_GAP

/** Tiles across this width, as few rows as leave each its room, and every tile as wide as the next. */
function across(tiles: readonly SchematicTile[], x: number, y: number, width: number, context: Context): { tiles: TileBox[]; height: number } {
  const most = Math.max(1, Math.floor((width + TILE_GAP) / (leastTile(tiles, context.level) + TILE_GAP)))
  const rows = Math.ceil(tiles.length / most)
  const columns = Math.ceil(tiles.length / rows)
  const tileWidth = (width - (columns - 1) * TILE_GAP) / columns
  const tileHeight = tallest(tiles, tileWidth, context)
  return { tiles: grid(tiles, columns, x, y, tileWidth, tileHeight, context), height: gridHeight(rows, tileHeight) }
}

// ── bands ────────────────────────────────────────────────────────────────

type Span = { x: number; width: number }

/** A name in the left column and what it holds beside it: a plain band, and a block with a row to itself. */
function beside(name: string, size: number, tiles: readonly SchematicTile[], place: BandPlace, at: Span & { y: number }, tilesFrom: number, context: Context) {
  const { level, t } = context
  const lines = wrapped(name, tilesFrom - at.x - 2 * BLOCK_PAD, size)
  const width = at.x + at.width - BAND_PAD - tilesFrom
  const said = lines.length * lineHeight(size) + 2 * BAND_PAD
  const place_ = (height: number) => textBox(at.x + BLOCK_PAD + 4, at.y + (height - lines.length * lineHeight(size)) / 2, tilesFrom - at.x - 2 * BLOCK_PAD, lines, size)
  if (level === 1) {
    const height = Math.max(said, 56)
    const count = textBox(tilesFrom, at.y + (height - lineHeight(TYPE.block)) / 2, width, [holdsWord(t, place, tiles.length)], TYPE.block)
    return { height, name: place_(height), count, tiles: [] as TileBox[] }
  }
  const held = place === 'runsOn'
    ? inTheirOwnWidths(tiles, tilesFrom, at.y + BAND_PAD, width)
    : across(tiles, tilesFrom, at.y + BAND_PAD, width, context)
  const height = Math.max(said, held.height + 2 * BAND_PAD)
  const down = (height - held.height) / 2 - BAND_PAD
  return { height, name: place_(height), tiles: down > 0 ? held.tiles.map((tile) => movedDown(tile, down)) : held.tiles }
}

function movedDown(tile: TileBox, by: number): TileBox {
  const move = <T extends Rect>(box: T): T => ({ ...box, y: box.y + by })
  return {
    ...move(tile), name: move(tile.name),
    ...(tile.technology ? { technology: move(tile.technology) } : {}),
    ...(tile.about ? { about: move(tile.about) } : {}),
  }
}

/** Platforms are names and no more: each as wide as it says, one after the other. */
function inTheirOwnWidths(tiles: readonly SchematicTile[], x: number, y: number, width: number): { tiles: TileBox[]; height: number } {
  const height = lineHeight(TYPE.detail) + 12
  let at = { x, y }
  const placed = tiles.map((tile): TileBox => {
    const words = tileName(tile)
    const wide = Math.min(width, textWidth(words, TYPE.detail) + 24)
    const lines = clipped(words, wide - 12, TYPE.detail, 1)
    if (at.x > x && at.x + wide > x + width) at = { x, y: at.y + height + 8 }
    const box = { x: at.x, y: at.y, width: wide, height }
    at = { x: at.x + wide + 8, y: at.y }
    return { ...box, tile, name: textBox(box.x + 6, box.y + 6, wide - 12, lines, TYPE.detail) }
  })
  return { tiles: placed, height: at.y - y + height }
}

const BLOCK_HEAD = 8

/** Blocks side by side: as few tiles deep as fits, each as wide as its share of the columns. */
function blockRow(blocks: readonly SchematicBlock[], place: BandPlace, at: Span & { y: number }, arrows: ReadonlySet<string>, context: Context): { blocks: BlockBox[]; height: number } {
  const { level, t } = context
  const gaps = blocks.slice(1).map((block, index) => (arrows.has(`${blocks[index].id}>${block.id}`) ? BESIDE_ROOM : BLOCK_GAP))
  const room = at.width - gaps.reduce((sum, gap) => sum + gap, 0) - blocks.length * 2 * BLOCK_PAD
  const least = Math.max(...blocks.map((block) => leastTile(block.tiles, level)))
  const deepest = Math.max(...blocks.map((block) => block.tiles.length))
  const columnsAt = (deep: number) => blocks.map((block) => Math.ceil(block.tiles.length / deep))
  // A tile as wide as each would be, the room shared by columns: what a column's gaps take is part of its share.
  const wideAt = (columns: readonly number[]) => {
    const count = columns.reduce((sum, one) => sum + one, 0)
    return (room - (count - columns.length) * TILE_GAP) / count
  }
  let deep = 1
  while (deep < deepest && wideAt(columnsAt(deep)) < least) deep += 1
  const columns = columnsAt(deep)
  const tileWidth = wideAt(columns)
  const tileHeight = Math.max(...blocks.map((block) => tallest(block.tiles, tileWidth, context)))
  const names = blocks.map((block, index) => wrapped(block.name ?? '', columns[index] * (tileWidth + TILE_GAP) - TILE_GAP, TYPE.block))
  const head = BLOCK_HEAD + Math.max(...names.map((lines) => lines.length)) * lineHeight(TYPE.block) + BLOCK_HEAD
  const height = level === 1 ? head + lineHeight(TYPE.detail) + BLOCK_PAD : head + gridHeight(deep, tileHeight) + BLOCK_PAD
  let x = at.x
  return {
    height,
    blocks: blocks.map((block, index): BlockBox => {
      const inner = columns[index] * (tileWidth + TILE_GAP) - TILE_GAP
      const rect = { x, y: at.y, width: inner + 2 * BLOCK_PAD, height }
      x += rect.width + (gaps[index] ?? 0)
      const name = textBox(rect.x + BLOCK_PAD, rect.y + BLOCK_HEAD, inner, names[index], TYPE.block)
      if (level > 1) return { ...rect, id: block.id, name, tiles: grid(block.tiles, columns[index], rect.x + BLOCK_PAD, rect.y + head, tileWidth, tileHeight, context) }
      return { ...rect, id: block.id, name, count: textBox(name.x, rect.y + head - BLOCK_HEAD, inner, [holdsWord(t, place, block.tiles.length)], TYPE.detail), tiles: [] }
    }),
  }
}

function richBand(band: SchematicBand, at: Span & { y: number }, arrows: ReadonlySet<string>, context: Context): BandBox {
  // Layers that share a row are a band with no name of its own: each says its own.
  const nameLines = band.name ? wrapped(band.name, at.width - 2 * BLOCK_PAD, TYPE.band) : []
  const name = textBox(at.x + BLOCK_PAD + 4, at.y + 10, Math.max(0, ...nameLines.map((line) => textWidth(line, TYPE.band))), nameLines, TYPE.band)
  const rows = [...new Set(band.blocks.map((block) => block.row))].map((row) => band.blocks.filter((block) => block.row === row))
  const blocks: BlockBox[] = []
  let y = nameLines.length > 0 ? name.y + name.height + 8 : at.y + BLOCK_PAD
  rows.forEach((row, index) => {
    if (index > 0) {
      const crossed = rows[index - 1].some((above) => row.some((below) => arrows.has(`${above.id}>${below.id}`)))
      y += crossed ? GAP : TILE_GAP + 4
    }
    const span = { x: at.x + BLOCK_PAD, width: at.width - 2 * BLOCK_PAD, y }
    if (row.length > 1) {
      const held = blockRow(row, band.place, span, arrows, context)
      blocks.push(...held.blocks)
      y += held.height
      return
    }
    const held = beside(row[0].name ?? '', TYPE.block, row[0].tiles, band.place, span, at.x + NAME_COLUMN, context)
    blocks.push({
      ...span, height: held.height, id: row[0].id, name: held.name, tiles: held.tiles, ...(held.count ? { count: held.count } : {}),
    })
    y += held.height
  })
  return { x: at.x, y: at.y, width: at.width, height: y + BLOCK_PAD - at.y, id: band.id, place: band.place, rich: true, name, blocks }
}

function plainBand(band: SchematicBand, at: Span & { y: number }, context: Context): BandBox {
  const held = beside(band.name, TYPE.band, band.blocks.flatMap((block) => block.tiles), band.place, at, at.x + NAME_COLUMN, context)
  const rect = { x: at.x, y: at.y, width: at.width, height: held.height }
  return {
    ...rect, id: band.id, place: band.place, rich: false, name: held.name, ...(held.count ? { count: held.count } : {}),
    blocks: [{ ...rect, id: band.blocks[0]?.id ?? band.id, tiles: held.tiles }],
  }
}

// ── the page ─────────────────────────────────────────────────────────────

const SWATCH = { width: 26, height: 16 }

/** The key, from the right of the page: one phase after the other. */
function keyOf({ schematic, t }: Context, right: number, y: number): KeyBox[] {
  if (schematic.phases.length < 2) return []
  let x = right
  return [...schematic.phases].reverse().map((phase): KeyBox => {
    const words = t(PHASE_KEYS[phase])
    const wide = textWidth(words, TYPE.key)
    x -= wide
    const name = textBox(x, y, wide, [words], TYPE.key)
    x -= SWATCH.width + 8
    const swatch = { ...SWATCH, x, y: y + (name.height - SWATCH.height) / 2 }
    const box = { x, y, width: SWATCH.width + 8 + wide, height: name.height, phase, swatch, name }
    x -= 22
    return box
  }).reverse()
}

/** The first sentences that fit a couple of lines: the page says what it is, and the rest is the system's own page. */
const ABOUT_WIDTH = 1100

/** What stands over the bands: the title, a line or two about it, and the key at the right. */
function headOf(schematic: Schematic, width: number, context: Context): Pick<SchematicLayout, 'title' | 'about' | 'key'> & { foot: number } {
  const key = keyOf(context, width - PAGE, PAGE + 10)
  const room = (key[0]?.x ?? width - PAGE) - PAGE - 24
  const title = textBox(PAGE, PAGE, room, wrapped(schematic.title, room, TYPE.title), TYPE.title)
  const foot = title.y + title.height
  if (!schematic.about) return { key, title, foot }
  const wide = Math.min(ABOUT_WIDTH, width - 2 * PAGE)
  const about = textBox(PAGE, foot + 6, wide, clipped(schematic.about, wide, TYPE.about, 2), TYPE.about)
  return { key, title, about, foot: about.y + about.height }
}

function laidOutAt(schematic: Schematic, width: number, context: Context): SchematicLayout {
  const { foot, ...head } = headOf(schematic, width, context)
  let y = foot + 22
  const margins = schematic.flows.filter((flow) => flow.route === 'margin').length
  const side = schematic.subject ? FRAME_SIDE : 0
  const [left, right] = [margins > 0 ? MARGIN : side, margins > 1 ? MARGIN : side]
  const span = { x: PAGE + left, width: width - 2 * PAGE - left - right }
  // Every pair with an arrow that runs between them, either way round: what asks for room.
  const joined = new Set(schematic.flows.filter((flow) => flow.route !== 'margin').flatMap((flow) => [`${flow.from}>${flow.to}`, `${flow.to}>${flow.from}`]))
  const ids = (band: SchematicBand) => [band.id, ...band.blocks.map((block) => block.id)]
  const crossed = (a: SchematicBand, b: SchematicBand) => ids(a).some((from) => ids(b).some((to) => joined.has(`${from}>${to}`)))

  const bands: BandBox[] = []
  let frame: SchematicLayout['frame']
  let above: SchematicBand | undefined
  for (const band of bandsOf(schematic)) {
    const starts = schematic.subject !== undefined && band.place === 'inside' && above?.place !== 'inside'
    const ends = frame !== undefined && band.place !== 'inside' && above?.place === 'inside'
    if (frame && ends) { y += FRAME_FOOT; frame = { ...frame, height: y - frame.y } }
    if (above) y += crossed(above, band) ? GAP : CLOSE
    if (starts && schematic.subject) {
      const name = textBox(span.x + 4, y + 10, span.width, wrapped(schematic.subject.name, span.width, TYPE.frame), TYPE.frame)
      frame = { x: PAGE, y, width: width - 2 * PAGE, height: 0, name: { ...name, width: Math.max(...name.lines.map((line) => textWidth(line, TYPE.frame))) } }
      y += FRAME_HEAD + name.height - lineHeight(TYPE.frame)
    }
    const box = hasBlocks(band) ? richBand(band, { ...span, y }, joined, context) : plainBand(band, { ...span, y }, context)
    bands.push(box)
    y += box.height
    above = band
  }
  if (frame && above?.place === 'inside') { y += FRAME_FOOT; frame = { ...frame, height: y - frame.y } }
  const drawn = { bands, ...(frame ? { frame } : {}) }
  return {
    level: context.level, width, height: y + PAGE, ...head, ...drawn,
    arrows: arrowsOf(schematic.flows, drawn, { left: PAGE + left / 2, right: width - PAGE - right / 2 }),
  }
}

/** A schematic laid out: the page width whose shape comes closest to the one asked for, unless one is given. */
export function layoutSchematic(schematic: Schematic, options: LayoutOptions = {}): SchematicLayout {
  const context: Context = { level: options.level ?? 2, t: options.t ?? SCHEMATIC_ENGLISH, schematic }
  const aspect = options.aspect ?? ASPECT
  const off = (layout: SchematicLayout) => Math.abs(Math.log(layout.width / layout.height / aspect)) + WIDE * Math.log(layout.width)
  return (options.width ? [options.width] : WIDTHS)
    .map((width) => laidOutAt(schematic, width, context))
    .reduce((best, one) => (off(one) < off(best) ? one : best))
}

/** Every tile where it stands, by the id of what it is. */
export function tileBoxes(layout: SchematicLayout): Map<ElementId, TileBox> {
  return new Map(layout.bands.flatMap((band) => band.blocks.flatMap((block) => block.tiles.map((tile) => [tile.tile.id, tile] as const))))
}
