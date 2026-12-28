// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The lines, their heads, and the one in hand. */
import { createContext, memo, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { edgeBounds, meets, rectOf } from '../bounds'
import { facingSides, OPPOSITE, OUTWARD, sidePoint } from '../handles'
import { HEAD_SIZE, markerId, markersOf } from '../markers'
import { getBezierPath, pathEnds } from '../paths'
import type { PathEnd } from '../paths'
import { MarkerType, Position } from '../types'
import type {
  ConnectionLineComponentProps, Edge, EdgeMarker, EdgeProps, EdgeTypes, HandleType, InternalNode, PathAttributes, XYPosition,
} from '../types'
import { classes } from './classes'
import { reconnect } from './connect'
import { useFlowStore, useHeld } from './context'

/** Told by whatever draws a line where it was drawn, so that its ends are taken hold of there. */
const DrawnPathContext = createContext<((path: string) => void) | null>(null)

/** A line's path, and under the pointer a wider one that cannot be seen: a thin line is easy to press. */
export function BaseEdge({ path, interactionWidth = 20, className, ...rest }: PathAttributes & { path: string; interactionWidth?: number }) {
  const tellDrawn = useContext(DrawnPathContext)
  useLayoutEffect(() => tellDrawn?.(path), [tellDrawn, path])
  return (
    <>
      <path {...rest} d={path} fill="none" className={classes('lv-flow__edge-path', className)} />
      {interactionWidth > 0 && <path d={path} fill="none" strokeOpacity={0} strokeWidth={interactionWidth} className="lv-flow__edge-interaction" />}
    </>
  )
}

/** The line drawn for a type nobody registered. */
function PlainEdge({ id, markerStart, markerEnd, style, ...ends }: EdgeProps) {
  const [path] = getBezierPath(ends)
  return <BaseEdge id={id} path={path} markerStart={markerStart} markerEnd={markerEnd} style={style} />
}

/** On the board: how large an end's grip is. */
const GRIP = 10

/** Puts a grip at the end of the line as drawn, just off the card, which is drawn over the line and would cover it. */
function putGrip(circle: SVGCircleElement | null, { at, along }: PathEnd): void {
  circle?.setAttribute('cx', String(at.x + along.x * GRIP))
  circle?.setAttribute('cy', String(at.y + along.y * GRIP))
}

/** The side of its card a line's drawn end is on, for the line in hand to leave it the same way. */
function sideOf({ along }: PathEnd): Position {
  if (Math.abs(along.x) >= Math.abs(along.y)) return along.x >= 0 ? Position.Right : Position.Left
  return along.y >= 0 ? Position.Bottom : Position.Top
}

type EdgeViewProps = {
  edge: Edge
  source: InternalNode
  target: InternalNode
  Drawing: ComponentType<EdgeProps>
  canvasId: string
  describedBy: string
  focusable: boolean
  /** Whether the caller hears of an end taken elsewhere at all. */
  reconnects: boolean
}

function useEnds({ edge, source, target }: Pick<EdgeViewProps, 'edge' | 'source' | 'target'>) {
  const { store } = useHeld()
  const from = rectOf(source)
  const to = rectOf(target)
  const facing = facingSides(from, to)
  const named = (node: string, id: string | null | undefined, type: HandleType): Position | undefined => {
    if (!id) return undefined
    for (const spec of store.handles) if (spec.nodeId === node && spec.id === id && spec.type === type) return spec.position
    return undefined
  }
  const sourcePosition = named(edge.source, edge.sourceHandle, 'source') ?? facing.source
  const targetPosition = named(edge.target, edge.targetHandle, 'target') ?? facing.target
  const a = sidePoint(from, sourcePosition)
  const b = sidePoint(to, targetPosition)
  return { sourceX: a.x, sourceY: a.y, sourcePosition, targetX: b.x, targetY: b.y, targetPosition }
}

const EdgeView = memo(function EdgeView({ edge, source, target, Drawing, canvasId, describedBy, focusable, reconnects }: EdgeViewProps) {
  const { store } = useHeld()
  const [inHand, setInHand] = useState(false)
  const ends = useEnds({ edge, source, target })
  const drawn = useRef<string | undefined>(undefined)
  const grips: Record<HandleType, RefObject<SVGCircleElement | null>> = { source: useRef(null), target: useRef(null) }
  const { source: sourceGrip, target: targetGrip } = grips
  const grippable = reconnects && (edge.reconnectable ?? true)
  const selected = edge.selected ?? false
  const selectable = edge.selectable ?? true

  const place = useCallback((path: string) => {
    drawn.current = path
    const at = pathEnds(path)
    if (!at) return
    putGrip(sourceGrip.current, at.start)
    putGrip(targetGrip.current, at.end)
  }, [sourceGrip, targetGrip])
  useLayoutEffect(() => { if (drawn.current !== undefined) place(drawn.current) }, [place, grippable, inHand])

  const tell = (name: 'onEdgeContextMenu' | 'onEdgeDoubleClick') => (event: ReactMouseEvent) => store.handlers[name]?.(event, edge)
  const click = (event: ReactMouseEvent) => {
    if (selectable) store.press('edge', edge.id, event.shiftKey)
    store.handlers.onEdgeClick?.(event, edge)
  }
  const take = (end: HandleType) => (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    const stays: HandleType = end === 'source' ? 'target' : 'source'
    const at = drawn.current === undefined ? undefined : pathEnds(drawn.current)
    const from = stays === 'source' ? at?.start : at?.end
    const fallback = stays === 'source'
      ? { x: ends.sourceX, y: ends.sourceY, position: ends.sourcePosition } : { x: ends.targetX, y: ends.targetY, position: ends.targetPosition }
    const place = from ? { ...from.at, position: sideOf(from) } : fallback
    const id = (stays === 'source' ? edge.sourceHandle : edge.targetHandle) ?? null
    reconnect(store, event.nativeEvent, edge, { nodeId: edge[stays], id, type: stays, ...place }, {
      onStart: () => { setInHand(true); store.handlers.onReconnectStart?.(event, edge, stays) },
      onEnd: () => setInHand(false),
    })
  }
  const grip = (end: HandleType, offset: Position, at: XYPosition) => (grippable === true || grippable === end) && (
    <circle
      ref={grips[end]} className={classes('lv-flow__edgeupdater', `lv-flow__edgeupdater-${end}`, 'nopan')} r={GRIP} fill="transparent" stroke="transparent"
      cx={at.x + OUTWARD[offset].x * GRIP} cy={at.y + OUTWARD[offset].y * GRIP} onPointerDown={take(end)}
    />
  )
  const head = (marker: EdgeMarker | undefined) => (marker ? `url('#${markerId(canvasId, marker)}')` : undefined)

  return (
    <g
      className={classes('lv-flow__edge', `lv-flow__edge-${edge.type ?? 'default'}`, selected && 'selected', selectable ? 'selectable' : 'inactive', edge.className)}
      data-id={edge.id}
      data-testid={`rf__edge-${edge.id}`}
      tabIndex={focusable ? 0 : undefined}
      role={focusable ? 'group' : edge.ariaLabel ? 'img' : undefined}
      aria-roledescription={focusable || edge.ariaLabel ? 'edge' : undefined}
      aria-label={edge.ariaLabel}
      aria-describedby={focusable ? describedBy : undefined}
      onClick={click}
      onDoubleClick={tell('onEdgeDoubleClick')}
      onContextMenu={tell('onEdgeContextMenu')}
    >
      <DrawnPathContext.Provider value={place}>
        {!inHand && (
          <Drawing
            id={edge.id} source={edge.source} target={edge.target} type={edge.type ?? 'default'} data={edge.data} selected={selected}
            style={edge.style} markerStart={head(edge.markerStart)} markerEnd={head(edge.markerEnd)} {...ends}
          />
        )}
      </DrawnPathContext.Provider>
      {grip('source', ends.sourcePosition, { x: ends.sourceX, y: ends.sourceY })}
      {grip('target', ends.targetPosition, { x: ends.targetX, y: ends.targetY })}
    </g>
  )
})

/** An arrowhead: its point is where the line ends, whichever end it is on. */
function Head({ id, marker }: { id: string; marker: EdgeMarker }) {
  const color = marker.color ?? 'none'
  const closed = marker.type === MarkerType.ArrowClosed
  return (
    <marker
      id={id} className="lv-flow__arrowhead" viewBox="-10 -10 20 20" refX="0" refY="0" orient="auto-start-reverse" markerUnits="strokeWidth"
      markerWidth={marker.width ?? HEAD_SIZE} markerHeight={marker.height ?? HEAD_SIZE}
    >
      <polyline
        className={marker.type} points={closed ? '-5,-4 0,0 -5,4 -5,-4' : '-5,-4 0,0 -5,4'} strokeLinecap="round" strokeLinejoin="round"
        style={{ stroke: color, strokeWidth: 1, fill: closed ? color : 'none' }}
      />
    </marker>
  )
}

export const EdgesLayer = memo(function EdgesLayer({ edgeTypes, canvasId, near, focusable, reconnects, describedBy }: {
  edgeTypes: EdgeTypes | undefined
  canvasId: string
  near: boolean
  focusable: boolean
  reconnects: boolean
  describedBy: string
}) {
  const edges = useFlowStore((state) => state.edges)
  const lookup = useFlowStore((state) => state.nodeLookup)
  const region = useFlowStore((state) => state.region)
  const heads = useMemo(() => markersOf(canvasId, edges), [canvasId, edges])
  // One drawing holds every line, so which is over which is their order in it.
  const ordered = useMemo(() => (edges.some((edge) => edge.zIndex) ? [...edges].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)) : edges), [edges])
  const drawn = ordered.flatMap((edge) => {
    const source = lookup.get(edge.source)
    const target = lookup.get(edge.target)
    // A line is there as long as its two cards are: whether either is drawn, or measured, is not asked.
    if (!source || !target) return []
    if (near && (!region || !meets(edgeBounds(edge, rectOf(source), rectOf(target)), region))) return []
    return [{ edge, source, target }]
  })
  const typeOf = (edge: Edge) => (edgeTypes?.[edge.type ?? 'default'] ?? PlainEdge) as ComponentType<EdgeProps>

  return (
    <div className="lv-flow__edges">
      <svg className="lv-flow__marker" aria-hidden="true">
        <defs>{[...heads].map(([id, marker]) => <Head key={id} id={id} marker={marker} />)}</defs>
      </svg>
      <svg className="lv-flow__lines">
        {drawn.map(({ edge, source, target }) => (
          <EdgeView
            key={edge.id} edge={edge} source={source} target={target} Drawing={typeOf(edge)} canvasId={canvasId} describedBy={describedBy}
            focusable={edge.focusable ?? focusable} reconnects={reconnects}
          />
        ))}
      </svg>
    </div>
  )
})

function PlainConnection({ fromX, fromY, toX, toY, fromPosition, toPosition }: ConnectionLineComponentProps) {
  const [path] = getBezierPath({ sourceX: fromX, sourceY: fromY, sourcePosition: fromPosition, targetX: toX, targetY: toY, targetPosition: toPosition })
  return <path className="lv-flow__connection-path" d={path} fill="none" />
}

/** The line in hand. */
export function ConnectionLayer({ component: Drawing = PlainConnection }: { component?: ComponentType<ConnectionLineComponentProps> }) {
  const connection = useFlowStore((state) => state.connection)
  if (!connection) return null
  const { from, to, fromPosition, toPosition, fromNode, toNode, isValid } = connection
  return (
    <svg className="lv-flow__connectionline">
      <g className="lv-flow__connection">
        <Drawing
          fromX={from.x} fromY={from.y} fromPosition={fromPosition} fromNode={fromNode} toX={to.x} toY={to.y} toPosition={toPosition ?? OPPOSITE[fromPosition]}
          toNode={toNode} connectionStatus={isValid === null ? null : isValid ? 'valid' : 'invalid'}
        />
      </g>
    </svg>
  )
}

/** Draws over the lines and under the cards, in the board's own units: a label, a handle on a line. */
export function EdgeLabelRenderer({ children }: { children: ReactNode }) {
  const layer = useFlowStore((state) => state.labelLayer)
  return layer ? createPortal(children, layer) : null
}

/** Draws in the board's own units. */
export function ViewportPortal({ children }: { children: ReactNode }) {
  const layer = useFlowStore((state) => state.portalLayer)
  return layer ? createPortal(children, layer) : null
}
