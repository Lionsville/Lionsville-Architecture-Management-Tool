// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The map: the whole board, small and still, and a frame over it round what the window
 * shows. The frame moves; the map does not (`minimap.ts`).
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { centreOf, holdsPoint, rectOf, waypointsOf } from '../bounds'
import { draggedFrame, frameOn, fromMap, mapOf, mappedBounds, onMap } from '../minimap'
import type { BoardMap } from '../minimap'
import type { FlowState } from '../store'
import type { Node, Rect, XYPosition } from '../types'
import { centredOn, clamp, transformOf, viewportOf, wheelZoom, zoomedAbout } from '../viewport'
import { chordHeld } from './chord'
import { classes } from './classes'
import { useFlowStore, useHeld } from './context'
import { follow } from './follow'
import { Panel } from './Panel'
import type { PanelPosition } from './Panel'

/** Part of the board that is not a card: a band, a group, a boundary. Drawn under the cards. */
export type MapRegion = { id: string; name?: string; rect: Rect; fill?: string; stroke?: string }

type Of<N extends Node, T> = T | ((node: N) => T)

export type MiniMapProps<N extends Node = Node> = {
  ariaLabel: string
  /** What the board is, where that is more than its cards: its sheet. */
  extent?: Rect
  regions?: readonly MapRegion[]
  nodeColor?: Of<N, string>
  nodeStrokeColor?: Of<N, string>
  /** The lines between the cards. */
  lineColor?: string
  bgColor?: string
  /** Over what the window does not show: a tint, for the map to stay readable under it. */
  maskColor?: string
  frameColor?: string
  position?: PanelPosition
  className?: string
  style?: CSSProperties
}

/** How long a press on the map takes to bring the board there. */
const THERE_MS = 200
/** How far an arrow key moves the window, as a share of it. */
const KEY_STEP = 0.1

const ARROWS: Record<string, XYPosition> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }

const saidFor = <N extends Node, T>(said: Of<N, T>, node: N): T => (typeof said === 'function' ? (said as (node: N) => T)(node) : said)

export function MiniMap<N extends Node = Node>({
  ariaLabel, extent, regions, nodeColor = 'var(--lv-flow-map-node)', nodeStrokeColor = 'none', lineColor = 'var(--lv-flow-map-line)', bgColor, maskColor, frameColor,
  position = 'bottom-right', className, style,
}: MiniMapProps<N>) {
  const root = useFlowStore((state) => state.domNode)
  const lookup = useFlowStore((state) => state.nodeLookup)
  // By what it says: a caller may work its sheet out afresh on every render.
  const sheet = extent ? `${extent.x},${extent.y},${extent.width},${extent.height}` : ''
  const map = useMemo(() => {
    const [x, y, width, height] = sheet.split(',').map(Number)
    return mapOf(mappedBounds([...lookup.values()].map(rectOf), sheet ? { x, y, width, height } : undefined))
  }, [lookup, sheet])
  const { element, frame, mask } = useFrame(map)
  const { press, key } = useMapGestures(map, element)

  // How large the map is, on the canvas, for what else stands in its corner.
  useLayoutEffect(() => {
    root?.style.setProperty('--lv-flow-map-height', `${map.height}px`)
    root?.style.setProperty('--lv-flow-map-width', `${map.width}px`)
    return () => { root?.style.removeProperty('--lv-flow-map-height'); root?.style.removeProperty('--lv-flow-map-width') }
  }, [root, map.height, map.width])

  return (
    <Panel position={position} className={classes('lv-flow__minimap', className)} style={{ background: bgColor, ...style }} data-testid="rf__minimap">
      <div ref={element} className="lv-flow__minimap-map" role="group" aria-label={ariaLabel} tabIndex={0} onPointerDown={press} onKeyDown={key}>
        <svg className="lv-flow__minimap-svg" width={map.width} height={map.height} viewBox={`0 0 ${map.width} ${map.height}`} aria-hidden="true">
          <MapRegions regions={regions} map={map} />
          <MapLines map={map} color={lineColor} />
          <g className="lv-flow__minimap-nodes">
            {[...lookup.values()].map((node) => {
              const rect = onMap(rectOf(node), map)
              const user = node.internals.userNode as N
              return (
                <rect
                  key={node.id} className={classes('lv-flow__minimap-node', node.selected && 'selected')} rx={1} {...rect}
                  // Never so thin that a card far off is no card at all.
                  width={Math.max(rect.width, 1)} height={Math.max(rect.height, 1)}
                  style={{ fill: saidFor(nodeColor, user), stroke: saidFor(nodeStrokeColor, user) }}
                />
              )
            })}
          </g>
          <path ref={mask} className="lv-flow__minimap-mask" fillRule="evenodd" style={{ fill: maskColor }} />
          <rect ref={frame} className="lv-flow__minimap-frame" rx={2} style={{ stroke: frameColor }} />
        </svg>
      </div>
    </Panel>
  )
}

const MapRegions = memo(function MapRegions({ regions = [], map }: { regions?: readonly MapRegion[]; map: BoardMap }) {
  return (
    <g className="lv-flow__minimap-regions">
      {regions.map(({ id, name, rect, fill, stroke }) => (
        <rect key={id} className="lv-flow__minimap-region" rx={1} {...onMap(rect, map)} style={{ fill, stroke }}>{name && <title>{name}</title>}</rect>
      ))}
    </g>
  )
})

/** Every line as one path, from the middle of a card by its bends to the middle of the other. */
function MapLines({ map, color }: { map: BoardMap; color: string }) {
  const edges = useFlowStore((state) => state.edges)
  const lookup = useFlowStore((state) => state.nodeLookup)
  const path = useMemo(() => edges.map((edge) => {
    const source = lookup.get(edge.source)
    const target = lookup.get(edge.target)
    if (!source || !target) return ''
    const points = [centreOf(rectOf(source)), ...waypointsOf(edge), centreOf(rectOf(target))]
    return `M${points.map((at) => `${(at.x * map.scale + map.x).toFixed(1)} ${(at.y * map.scale + map.y).toFixed(1)}`).join('L')}`
  }).join(''), [edges, lookup, map])
  return <path className="lv-flow__minimap-lines" d={path} style={{ stroke: color }} />
}

/** Writes the frame, and the tint round it, as the board moves. */
function useFrame(map: BoardMap) {
  const { store } = useHeld()
  const element = useRef<HTMLDivElement>(null)
  const frame = useRef<SVGRectElement>(null)
  const mask = useRef<SVGPathElement>(null)
  useLayoutEffect(() => {
    let held: { transform: FlowState['transform']; width: number; height: number } | undefined
    const put = (state: FlowState) => {
      if (held && held.transform === state.transform && held.width === state.width && held.height === state.height) return
      held = state
      const rect = frameOn(map, state.transform, state)
      // Its stroke is drawn half outside it: kept whole at the map's edge.
      for (const [name, value] of Object.entries({ x: rect.x + 1, y: rect.y + 1, width: rect.width - 2, height: rect.height - 2 })) frame.current?.setAttribute(name, String(value))
      mask.current?.setAttribute('d', `M0 0H${map.width}V${map.height}H0ZM${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`)
    }
    put(store.getState())
    return store.subscribe(put)
  }, [store, map])
  return { element, frame, mask }
}

/** A press goes there, a drag takes the frame along, the wheel zooms, and the arrows move the window. */
function useMapGestures(map: BoardMap, element: { readonly current: HTMLDivElement | null }) {
  const { store } = useHeld()

  useEffect(() => {
    const target = element.current
    const turn = (event: WheelEvent) => {
      event.preventDefault()
      const { transform, width, height } = store.getState()
      const { minZoom, maxZoom } = store.handlers
      store.setTransform(zoomedAbout(transform, { x: width / 2, y: height / 2 }, clamp(transform[2] * wheelZoom(event), minZoom, maxZoom)))
    }
    target?.addEventListener('wheel', turn, { passive: false })
    return () => target?.removeEventListener('wheel', turn)
  }, [store, element])

  const press = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const box = event.currentTarget.getBoundingClientRect()
    const at = { x: event.clientX - box.left, y: event.clientY - box.top }
    const there = () => {
      const state = store.getState()
      return centredOn(fromMap(at, map), state, state.transform[2])
    }
    const first = store.getState()
    // Held by the frame it goes on from where it is; held beside it, the frame comes to the hand first.
    let start = holdsPoint(frameOn(map, first.transform, first), at) ? viewportOf(first.transform) : undefined
    follow(store, event.nativeEvent, {
      onStart: () => { start ??= there() },
      onMove: (move) => {
        if (start) store.setTransform(transformOf(draggedFrame(start, { x: move.clientX - event.clientX, y: move.clientY - event.clientY }, map)))
      },
      // No click on the board follows a drag on the map.
      onEnd: () => { store.swallowClick = false },
      onClick: () => { void store.moveTo(there(), { duration: THERE_MS }) },
    })
  }

  const key = (event: ReactKeyboardEvent) => {
    const way = ARROWS[event.key]
    if (!way || event.altKey || chordHeld(event)) return
    event.preventDefault()
    // The arrows move a selected card everywhere else.
    event.stopPropagation()
    const { transform: [x, y, zoom], width, height } = store.getState()
    store.setTransform([x - way.x * width * KEY_STEP, y - way.y * height * KEY_STEP, zoom])
  }
  return { press, key }
}
