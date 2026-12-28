// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the canvas draws of a schematic: the page behind, a band, a block, a tile, an
 * arrow and its words, each at the place the layout gave it. They read what is
 * pointed at and what is picked from a context, so pointing at a tile repaints the
 * few that change and hands the canvas no new nodes.
 */
import { createContext, memo, useContext } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react'
import { Handle, Position } from '@xyflow/react'
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react'
import { useStrings } from '../../i18n/LanguageContext'
import type { Translate } from '../../i18n/strings'
import type { ElementId } from '../../model/types'
import { chordHeld } from '../../widgets/kit/keys'
import type { Near } from '../near'
import { tileName } from '../schematicLayout'
import type { ArrowBox, BandBox, BlockBox, Rect, SchematicLayout, TextBox, TileBox } from '../schematicLayout'
import type { DrawnFlow, SchematicFlow, SchematicTile } from '../types'
import { PHASE_KEYS } from '../words'
import { BAND_FILL, inkVar, phasePaint, tilePaint } from './paint'
import type { Paint } from './paint'
import { ARROW_HEAD, arrowPath, headAt, OPENS_MARK } from './shapes'

export type SchematicActs = {
  near: Near | undefined
  /** The parts are in more than one phase, so a fill says which. */
  several: boolean
  selected: ReadonlySet<ElementId>
  /** What is pointed at, or has the focus. */
  point: (id: string | undefined) => void
  pick: (ids: readonly ElementId[], more: boolean) => void
  open: (tile: SchematicTile) => void
  ask: (flow: DrawnFlow, anchor: HTMLElement) => void
}

const Acts = createContext<SchematicActs | undefined>(undefined)
export const SchematicActsProvider = Acts.Provider

function useActs(): SchematicActs {
  const acts = useContext(Acts)
  if (!acts) throw new Error('A schematic node is drawn inside SchematicView.')
  return acts
}

/** Pointing and focusing are one thing: the keyboard sees what the pointer does. */
function usePointing(id: string) {
  const { point } = useActs()
  return {
    onMouseEnter: () => point(id), onMouseLeave: () => point(undefined),
    onFocus: () => point(id), onBlur: () => point(undefined),
  }
}

/** Words where the layout put them, line by line: the browser breaks none of its own. */
function Words({ box, within, className, centred }: { box: TextBox; within: Rect; className: string; centred?: boolean }) {
  const line = box.height / box.lines.length
  return (
    <span
      className={`lv-schematic__words ${className}`}
      data-centred={centred || undefined}
      style={{ left: box.x - within.x, top: box.y - within.y, width: box.width, fontSize: box.size, lineHeight: `${line}px` }}
    >
      {box.lines.map((words, at) => <span key={at}>{words}</span>)}
    </span>
  )
}

const painted = (paint: Paint): CSSProperties => ({
  background: inkVar(paint.fill), borderColor: inkVar(paint.edge), color: inkVar(paint.ink), borderStyle: paint.dashed ? 'dashed' : 'solid',
})

/** Where the arrows end. Drawn by nobody: a canvas finds the ends of a line by them. */
function Ends() {
  return (
    <>
      <Handle type="target" position={Position.Top} className="lv-schematic__end" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} className="lv-schematic__end" isConnectable={false} />
    </>
  )
}

export type PageNode = Node<{ layout: SchematicLayout }, 'schematicPage'>
export type BandNode = Node<{ band: BandBox; parts: readonly ElementId[] }, 'schematicBand'>
export type BlockNode = Node<{ block: BlockBox; parts: readonly ElementId[] }, 'schematicBlock'>
export type TileNode = Node<{ box: TileBox; band: BandBox; detail: boolean }, 'schematicTile'>
export type LabelNode = Node<{ arrow: ArrowBox; ends: string }, 'schematicLabel'>
export type SchematicNode = PageNode | BandNode | BlockNode | TileNode | LabelNode
export type ArrowEdge = Edge<{ arrow: ArrowBox }, 'schematicArrow'>

const Page = memo(function Page({ data: { layout } }: NodeProps<PageNode>) {
  const { t } = useStrings()
  const page = { x: 0, y: 0, width: layout.width, height: layout.height }
  const { frame } = layout
  return (
    <div className="lv-schematic__page">
      <Words box={layout.title} within={page} className="lv-schematic__title" />
      {layout.about && <Words box={layout.about} within={page} className="lv-schematic__quiet" />}
      {layout.key.map((one) => (
        <span key={one.phase} data-key={one.phase}>
          <span
            className="lv-schematic__swatch"
            style={{ left: one.swatch.x, top: one.swatch.y, width: one.swatch.width, height: one.swatch.height, ...painted(phasePaint(one.phase)) }}
          />
          <span className="lv-schematic__words lv-schematic__quiet" style={{ left: one.name.x, top: one.name.y, fontSize: one.name.size }}>{t(PHASE_KEYS[one.phase])}</span>
        </span>
      ))}
      {frame && (
        <div className="lv-schematic__frame" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}>
          <Words box={frame.name} within={frame} className="lv-schematic__frame-name" />
        </div>
      )}
    </div>
  )
})

/** The name of a band or a block: a press picks all that is in it. */
function AreaName({ box, within, className, parts, id }: { box: TextBox; within: Rect; className: string; parts: readonly ElementId[]; id: string }) {
  const { pick, point } = useActs()
  return (
    <button
      type="button"
      className="lv-schematic__area"
      onClick={(event) => pick(parts, event.shiftKey || chordHeld(event))}
      onFocus={() => point(id)}
      onBlur={() => point(undefined)}
      aria-label={box.lines.join(' ')}
    >
      <Words box={box} within={within} className={className} />
    </button>
  )
}

const Band = memo(function Band({ data: { band, parts } }: NodeProps<BandNode>) {
  const { point } = useActs()
  return (
    <div className="lv-schematic__band" style={{ background: inkVar(BAND_FILL[band.place]) }} onMouseEnter={() => point(band.id)} onMouseLeave={() => point(undefined)}>
      <Ends />
      <AreaName box={band.name} within={band} className="lv-schematic__band-name" parts={parts} id={band.id} />
      {band.count && <Words box={band.count} within={band} className="lv-schematic__quiet" />}
    </div>
  )
})

const Block = memo(function Block({ data: { block, parts } }: NodeProps<BlockNode>) {
  const { point } = useActs()
  return (
    <div className="lv-schematic__block" onMouseEnter={() => point(block.id)} onMouseLeave={() => point(undefined)}>
      <Ends />
      {block.name && <AreaName box={block.name} within={block} className="lv-schematic__block-name" parts={parts} id={block.id} />}
      {block.count && <Words box={block.count} within={block} className="lv-schematic__quiet" />}
    </div>
  )
})

function tileSays(tile: SchematicTile, t: Translate): string {
  if (tile.opens) return t('schematic.opens', { name: tile.name })
  return tile.holding ? t('schematic.holds', { name: tile.name, count: tile.holding.length }) : tile.name
}

const Tile = memo(function Tile({ data: { box, band, detail } }: NodeProps<TileNode>) {
  const { t } = useStrings()
  const { near, several, selected, pick, open } = useActs()
  const { tile } = box
  const pointing = usePointing(tile.id)
  const chip = band.place === 'runsOn'
  const whole = detail && !chip
  // Enter goes in where there is somewhere to go, as a double press does; Space picks, as a press does.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !tile.opens) return
    event.preventDefault()
    open(tile)
  }
  return (
    <button
      type="button"
      className={chip ? 'lv-schematic__tile lv-schematic__tile--chip' : 'lv-schematic__tile'}
      style={painted(tilePaint(band.place, tile.phase, several))}
      aria-label={tileSays(tile, t)}
      aria-pressed={selected.has(tile.id)}
      data-dimmed={(near && !near.tiles.has(tile.id)) || undefined}
      title={[tileName(tile), tile.technology, t(PHASE_KEYS[tile.phase]), tile.about].filter(Boolean).join('\n')}
      onClick={(event: MouseEvent) => pick([tile.id], event.shiftKey || chordHeld(event))}
      onDoubleClick={() => { if (tile.opens) open(tile) }}
      onKeyDown={onKeyDown}
      {...pointing}
    >
      <Words box={box.name} within={box} className={whole ? 'lv-schematic__strong' : ''} centred={!whole} />
      {box.technology && <Words box={box.technology} within={box} className="" />}
      {box.about && <Words box={box.about} within={box} className="" />}
      {tile.opens && <svg className="lv-schematic__opens" width="10" height="10" aria-hidden="true"><path d={OPENS_MARK} /></svg>}
    </button>
  )
})

/** The words of an arrow are what is pressed and tabbed to: a line two pixels wide is neither. */
const Label = memo(function Label({ data: { arrow, ends } }: NodeProps<LabelNode>) {
  const { t } = useStrings()
  const { near, ask } = useActs()
  const { flow, label, over } = arrow
  const within = { ...label, x: label.x - 4, y: label.y - 3 }
  return (
    <button
      type="button"
      className="lv-schematic__label"
      data-over={over || undefined}
      data-dimmed={(near && !near.flows.has(flow.id)) || undefined}
      data-picked={near?.flows.has(flow.id) || undefined}
      aria-label={t('schematic.arrow', { ends, label: flow.label })}
      aria-haspopup="dialog"
      title={flow.title}
      onClick={(event) => ask(flow, event.currentTarget)}
      {...usePointing(flow.id)}
    >
      <Words box={label} within={within} className="" centred={over || flow.route === 'beside'} />
    </button>
  )
})

const Arrow = memo(function Arrow({ data }: EdgeProps<ArrowEdge>) {
  const { near, point } = useActs()
  if (!data) return null
  const { flow, points, heads } = data.arrow
  const head = (at: ReturnType<typeof headAt>) => (
    <path className="lv-schematic__head" d={ARROW_HEAD} transform={`translate(${at.x} ${at.y}) rotate(${at.angle})`} />
  )
  const d = arrowPath(points)
  return (
    <g
      className="lv-schematic__arrow"
      data-dimmed={(near && !near.flows.has(flow.id)) || undefined}
      data-picked={near?.flows.has(flow.id) || undefined}
      onMouseEnter={() => point(flow.id)}
      onMouseLeave={() => point(undefined)}
    >
      <title>{flow.title}</title>
      <path className="lv-schematic__hit" d={d} />
      <path className="lv-schematic__line" d={d} />
      {heads.end && head(headAt(points[points.length - 2], points[points.length - 1]))}
      {heads.start && head(headAt(points[1], points[0]))}
    </g>
  )
})

export const NODE_TYPES = { schematicPage: Page, schematicBand: Band, schematicBlock: Block, schematicTile: Tile, schematicLabel: Label }
export const EDGE_TYPES = { schematicArrow: Arrow }

const PAGE_ID = 'schematic:page'
export const labelId = (flowId: string) => `label:${flowId}`

/** The ends of an arrow in words, by the names the drawing has for them. */
export function endsOf(flow: SchematicFlow, layout: SchematicLayout, t: Translate): string {
  const names = new Map(layout.bands.flatMap((band) => {
    const name = band.name.lines.join(' ')
    // A plain band's one block has no name of its own.
    return [[band.id, name] as const, ...band.blocks.map((block) => [block.id, block.name?.lines.join(' ') ?? name] as const)]
  }))
  return t(flow.both ? 'schematic.flowBoth' : 'schematic.flowBetween', { from: names.get(flow.from) ?? '', to: names.get(flow.to) ?? '' })
}

const STILL = { draggable: false, selectable: false, focusable: false, connectable: false } as const
const placed = ({ x, y, width, height }: Rect) => ({ position: { x, y }, width, height, ...STILL })

/** Behind to front: the page, the bands, the blocks and then what is pressed. An arrow runs over a band to the block it ends at. */
const DEPTH = { page: -3, band: -2, block: -1, tile: 1, arrow: 1, label: 2 } as const

export function canvasOf(layout: SchematicLayout, partsOf: ReadonlyMap<string, readonly ElementId[]>, t: Translate): { nodes: SchematicNode[]; edges: ArrowEdge[] } {
  const nodes: SchematicNode[] = [{
    id: PAGE_ID, type: 'schematicPage', data: { layout }, zIndex: DEPTH.page, ...placed({ x: 0, y: 0, width: layout.width, height: layout.height }),
  }]
  for (const band of layout.bands) {
    nodes.push({ id: band.id, type: 'schematicBand', data: { band, parts: partsOf.get(band.id) ?? [] }, zIndex: DEPTH.band, ...placed(band) })
    for (const block of band.blocks) {
      if (band.rich) nodes.push({ id: block.id, type: 'schematicBlock', data: { block, parts: partsOf.get(block.id) ?? [] }, zIndex: DEPTH.block, ...placed(block) })
      for (const box of block.tiles) {
        nodes.push({ id: `tile:${box.tile.id}`, type: 'schematicTile', data: { box, band, detail: layout.level === 3 }, zIndex: DEPTH.tile, ...placed(box) })
      }
    }
  }
  for (const arrow of layout.arrows) {
    const { x, y, width, height } = arrow.label
    nodes.push({
      id: labelId(arrow.flow.id), type: 'schematicLabel', data: { arrow, ends: endsOf(arrow.flow, layout, t) }, zIndex: DEPTH.label,
      ...placed({ x: x - 4, y: y - 3, width: width + 8, height: height + 6 }),
    })
  }
  const edges = layout.arrows.map((arrow): ArrowEdge => ({
    id: arrow.flow.id, type: 'schematicArrow', source: arrow.flow.from, target: arrow.flow.to, data: { arrow },
    zIndex: DEPTH.arrow, selectable: false, focusable: false, ariaLabel: `${endsOf(arrow.flow, layout, t)}: ${arrow.flow.label}`,
  }))
  return { nodes, edges }
}
