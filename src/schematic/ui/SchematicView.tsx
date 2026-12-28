// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * A view as a schematic, on the canvas (ADR-0053): the picture a person would draw
 * to say what a system does, made from the model each time it is looked at.
 *
 * It opens whole in its window. Pointing at a part, or tabbing to it, keeps what it
 * talks to and lets the rest recede; an arrow says the lines behind it when it is
 * pressed; and a part with a view under it is gone into with a double press or
 * Enter. Nothing on it can be moved: what would change it is the model.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { ReactFlow, ReactFlowProvider, useReactFlow, useViewport } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useStrings } from '../../i18n/LanguageContext'
import type { DesignDiagram, DesignModel, ElementId } from '../../model/types'
import { Button } from '../../widgets/kit/Button'
import { CanvasDock } from '../../widgets/kit/CanvasDock'
import { Segmented } from '../../widgets/kit/Segmented'
import { steppedZoomTarget, useCanvasZoom } from '../../widgets/kit/useCanvasZoom'
import { stepZoomAlong } from '../../widgets/kit/zoom'
import type { Point, ZoomRange } from '../../widgets/kit/zoom'
import { nearTo } from '../near'
import { schematicOf } from '../schematic'
import { layoutSchematic } from '../schematicLayout'
import type { SchematicLayout } from '../schematicLayout'
import { bandsOf, hasBlocks } from '../types'
import type { DrawnFlow, Schematic, SchematicLevel, SchematicTile } from '../types'
import { counted } from '../words'
import { LinesPopover } from './LinesPopover'
import type { LinesAsked } from './LinesPopover'
import { canvasOf, EDGE_TYPES, endsOf, labelId, NODE_TYPES, SchematicActsProvider } from './schematicNodes'
import type { SchematicActs } from './schematicNodes'
import '../../widgets/kit/hidden.css'
import './SchematicView.css'

export type SchematicViewProps = {
  model: DesignModel
  diagram: DesignDiagram
  day?: string
  level: SchematicLevel
  onLevel: (level: SchematicLevel) => void
  selectedIds?: ReadonlySet<ElementId>
  onSelect?: (ids: ElementId[]) => void
  /** A part with a view under it, gone into. */
  onOpen?: (elementId: ElementId) => void
  /** The board this is read from, with these on it to look at. */
  onOpenDetailed?: (focus?: ElementId[]) => void
}

const RANGE: ZoomRange = { floor: 0.05, ceiling: 4, stops: [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] }
/** Whole, and a small schematic no larger than reads as a page: its own margins are the air round it. */
const LARGEST_FIT = 1.25
const NOTHING: ReadonlySet<ElementId> = new Set()
const LEVELS: readonly SchematicLevel[] = [1, 2, 3]
const LEVEL_KEYS = { 1: 'schematic.levelBands', 2: 'schematic.levelTiles', 3: 'schematic.levelDetail' } as const

/** The shape of the room it is drawn in, in steps, so a window dragged wider lays it out a few times and not at every pixel. */
function useShape(): { shape: number | undefined; watch: (element: HTMLElement | null) => void } {
  const [shape, setShape] = useState<number>()
  const watching = useRef<ResizeObserver | undefined>(undefined)
  const watch = useCallback((element: HTMLElement | null) => {
    watching.current?.disconnect()
    if (!element) return
    const read = () => {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) setShape(Math.min(2.4, Math.max(0.8, Math.round((width / height) * 5) / 5)))
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    watching.current = new ResizeObserver(read)
    watching.current.observe(element)
  }, [])
  return { shape, watch }
}

/**
 * Fits it to its room as it opens and whenever it is laid out anew, and again as the
 * room changes until a person has moved it. From the layout's own size: the canvas's
 * fit goes by the boxes it has measured, which just after a change are the last ones.
 */
function useFitted(layout: SchematicLayout, container: RefObject<HTMLDivElement | null>) {
  const { setViewport } = useReactFlow()
  const moved = useRef(false)
  const fit = useCallback(() => {
    const box = container.current?.getBoundingClientRect()
    moved.current = false
    if (!box || !(box.width > 0) || !(box.height > 0)) return
    const zoom = Math.max(RANGE.floor, Math.min(box.width / layout.width, box.height / layout.height, LARGEST_FIT))
    void setViewport({ x: (box.width - layout.width * zoom) / 2, y: (box.height - layout.height * zoom) / 2, zoom })
  }, [layout, container, setViewport])
  useEffect(() => {
    fit()
    const element = container.current
    if (!element || typeof ResizeObserver === 'undefined') return undefined
    const watching = new ResizeObserver(() => { if (!moved.current) fit() })
    watching.observe(element)
    return () => watching.disconnect()
  }, [fit, container])
  /** A move nobody's hand made is the canvas following a call, and has no event. */
  const onMoveStart = useCallback((event: unknown) => { if (event) moved.current = true }, [])
  return { fit, onMoveStart }
}

function Dock({ onFit }: { onFit: () => void }) {
  const { zoomTo, getZoom } = useReactFlow()
  const { zoom } = useViewport()
  return (
    <CanvasDock
      corner={false}
      zoom={zoom}
      floor={RANGE.floor}
      ceiling={RANGE.ceiling}
      onZoomIn={() => void zoomTo(stepZoomAlong(getZoom(), 'in', RANGE))}
      onZoomOut={() => void zoomTo(stepZoomAlong(getZoom(), 'out', RANGE))}
      onFit={onFit}
      onHome={() => void zoomTo(1)}
      data-testid="schematic-zoom"
    />
  )
}

/** ⌘ or Ctrl with + − 0, ⇧ 1 and the board's own = and −, as on every canvas; the wheel and a pinch are the canvas's. */
function useZoomKeys(container: RefObject<HTMLDivElement | null>, onFit: () => void) {
  const { getViewport, getZoom, setViewport } = useReactFlow()
  return useCanvasZoom(steppedZoomTarget({
    zoom: getZoom,
    to: (zoom: number, at?: Point) => {
      const box = container.current?.getBoundingClientRect()
      const about = at ?? { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 }
      const held = getViewport()
      const ratio = zoom / held.zoom
      void setViewport({ x: about.x - (about.x - held.x) * ratio, y: about.y - (about.y - held.y) * ratio, zoom })
    },
    fit: onFit,
    pan: (dx) => { const held = getViewport(); void setViewport({ ...held, x: held.x + dx }) },
  }, RANGE), { wheel: false })
}

/** What the drawing says, as headings and lists: its bands, what is in them, and what runs between. */
function Outline({ schematic, layout }: { schematic: Schematic; layout: SchematicLayout }) {
  const { t } = useStrings()
  return (
    <div className="kit-hidden">
      <h2>{t('schematic.outline')}</h2>
      <ul>
        {bandsOf(schematic).map((band) => (
          <li key={band.id}>
            <h3>{band.name}</h3>
            <ul>
              {hasBlocks(band)
                ? band.blocks.map((block) => (
                  <li key={block.id}><h4>{block.name}</h4><ul>{block.tiles.map((tile) => <li key={tile.id}>{tile.name}</li>)}</ul></li>
                ))
                : band.blocks.flatMap((block) => block.tiles).map((tile) => <li key={tile.id}>{tile.name}</li>)}
            </ul>
          </li>
        ))}
      </ul>
      {schematic.flows.length > 0 && (
        <>
          <h3>{t('schematic.outlineFlows')}</h3>
          <ul>{schematic.flows.map((flow) => <li key={flow.id}>{t('schematic.arrow', { ends: endsOf(flow, layout, t), label: flow.label })}</li>)}</ul>
        </>
      )}
    </div>
  )
}

/** The ids of what is in each band and block: what a press on its name picks. */
function partsIn(schematic: Schematic): Map<string, ElementId[]> {
  return new Map(bandsOf(schematic).flatMap((band) => [
    [band.id, band.blocks.flatMap((block) => block.tiles.map((tile) => tile.id))] as const,
    ...band.blocks.map((block) => [block.id, block.tiles.map((tile) => tile.id)] as const),
  ]))
}

type DrawingProps = SchematicViewProps & { schematic: Schematic; layout: SchematicLayout; onAsk: (asked: LinesAsked) => void }

function Drawing({ schematic, layout, selectedIds = NOTHING, onSelect, onOpen, onOpenDetailed, level, onLevel, onAsk }: DrawingProps) {
  const { t } = useStrings()
  const [pointed, setPointed] = useState<string>()
  const container = useRef<HTMLDivElement | null>(null)
  const { fit, onMoveStart } = useFitted(layout, container)
  const zoomKeys = useZoomKeys(container, fit)
  const attach = useCallback((element: HTMLDivElement | null) => { container.current = element; zoomKeys(element) }, [zoomKeys])
  const { nodes, edges } = useMemo(() => canvasOf(layout, partsIn(schematic), t), [layout, schematic, t])
  const near = useMemo(() => (pointed ? nearTo(schematic, pointed) : undefined), [schematic, pointed])

  const ask = useCallback((flow: DrawnFlow, anchor: HTMLElement) => {
    onAsk({ anchor, heading: endsOf(flow, layout, t), flows: [flow] })
  }, [layout, onAsk, t])
  const acts = useMemo((): SchematicActs => ({
    near, several: schematic.phases.length > 1, selected: selectedIds, point: setPointed, ask,
    pick: (ids, more) => {
      if (!more) { onSelect?.([...ids]); return }
      // With a key held, what was all picked is let go again and anything else joins.
      const all = ids.every((id) => selectedIds.has(id))
      onSelect?.(all ? [...selectedIds].filter((id) => !ids.includes(id)) : [...new Set([...selectedIds, ...ids])])
    },
    open: (tile: SchematicTile) => onOpen?.(tile.id),
  }), [near, schematic, selectedIds, ask, onSelect, onOpen])

  const hidden = schematic.hidden.reduce((sum, flow) => sum + flow.count, 0)
  return (
    <SchematicActsProvider value={acts}>
      <div className="lv-schematic__bar">
        <Segmented
          label={t('schematic.level')}
          value={`${level}`}
          options={LEVELS.map((one) => ({ value: `${one}`, label: t(LEVEL_KEYS[one]) }))}
          onChange={(value) => onLevel(Number(value) as SchematicLevel)}
        />
        {onOpenDetailed && <Button variant="quiet" onClick={() => onOpenDetailed()}>{t('schematic.openDetailed')}</Button>}
        <span className="lv-schematic__spring" />
        {hidden > 0 && (
          <Button
            variant="quiet"
            aria-haspopup="dialog"
            onClick={(event) => onAsk({
              anchor: event.currentTarget, heading: counted(t, 'schematic.hiddenOne', 'schematic.hidden', hidden), about: t('schematic.hiddenAbout'), flows: schematic.hidden,
            })}
          >{counted(t, 'schematic.hiddenOne', 'schematic.hidden', hidden)}</Button>
        )}
        <Dock onFit={fit} />
      </div>
      <div className="lv-schematic__canvas" ref={attach}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onInit={() => fit()}
          onMoveStart={onMoveStart}
          minZoom={RANGE.floor}
          maxZoom={RANGE.ceiling}
          panOnScroll
          zoomOnDoubleClick={false}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          disableKeyboardA11y
          proOptions={{ hideAttribution: true }}
          onPaneClick={() => { if (selectedIds.size > 0) onSelect?.([]) }}
          onEdgeClick={(_, edge) => {
            const anchor = container.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(labelId(edge.id))}"] button`)
            if (edge.data && anchor) ask(edge.data.arrow.flow, anchor)
          }}
        />
      </div>
    </SchematicActsProvider>
  )
}

export function SchematicView(props: SchematicViewProps) {
  const { model, diagram, day, level, onOpenDetailed } = props
  const { t } = useStrings()
  const { shape, watch } = useShape()
  const [asked, setAsked] = useState<LinesAsked>()
  const schematic = useMemo(() => schematicOf(model, diagram, { t, ...(day ? { day } : {}) }), [model, diagram, day, t])
  const layout = useMemo(() => layoutSchematic(schematic, { level, t, ...(shape ? { aspect: shape } : {}) }), [schematic, level, t, shape])
  // What was asked about is gone with the drawing it was asked of.
  useEffect(() => setAsked(undefined), [schematic, level])
  if (bandsOf(schematic).length === 0) return <p className="lv-schematic__nothing">{t('schematic.nothing')}</p>
  return (
    <section className="lv-schematic" ref={watch} aria-label={t('schematic.region', { name: schematic.title })}>
      <Outline schematic={schematic} layout={layout} />
      <ReactFlowProvider>
        <Drawing {...props} schematic={schematic} layout={layout} onAsk={setAsked} />
      </ReactFlowProvider>
      <LinesPopover asked={asked} onClose={() => setAsked(undefined)} {...(onOpenDetailed ? { onShow: onOpenDetailed } : {})} />
    </section>
  )
}
