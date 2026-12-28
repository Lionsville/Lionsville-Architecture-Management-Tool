// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The canvas: cards and lines on a board, and a window over it.
 *
 * The cards and lines are the caller's, and so is what is selected among them: a gesture
 * reports changes, and the lists come back changed. Where the window stands is the
 * canvas's own, and is written on one element: nothing on the board renders for a pan or
 * a zoom.
 *
 * It takes no keys. A card and a line take the focus, and what a key does there is the
 * keymap's of whoever draws the canvas, said in `ariaLabelConfig`.
 */
import { useContext, useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { ComponentType, HTMLAttributes, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react'
import type { FlowInstance } from '../instance'
import { DEFAULTS, selectedBounds } from '../store'
import type { FlowState } from '../store'
import type {
  AriaLabelConfig, ConnectionLineComponentProps, Edge, EdgeTypes, FlowHandlers, Node, NodeTypes, OnSelectionChangeParams, Viewport,
} from '../types'
import { cssTransform, transformOf } from '../viewport'
import { answerPane } from './answerPane'
import { classes } from './classes'
import { FlowContext, FlowProvider, useFlowStore, useHeld } from './context'
import { dragNodes } from './dragNodes'
import { ConnectionLayer, EdgesLayer } from './EdgesLayer'
import { NodesLayer } from './NodesLayer'
import '../flow.css'

type Told<N extends Node, E extends Edge> = Partial<FlowHandlers<N, E>>

export type FlowProps<N extends Node = Node, E extends Edge = Edge> = Told<N, E>
  & Omit<HTMLAttributes<HTMLDivElement>, keyof FlowHandlers | 'onScroll'>
  & {
    nodes: N[]
    edges: E[]
    nodeTypes?: NodeTypes
    edgeTypes?: EdgeTypes
    /** Whether a line takes the focus where it does not say so for itself. */
    edgesFocusable?: boolean
    connectionLineComponent?: ComponentType<ConnectionLineComponentProps>
    defaultViewport?: Viewport
    ariaLabelConfig?: AriaLabelConfig
    /** The canvas has its size and its cards, and nothing has been painted yet. */
    onInit?: (instance: FlowInstance<N, E>) => void
    children?: ReactNode
  }

export function Flow<N extends Node = Node, E extends Edge = Edge>(props: FlowProps<N, E>) {
  const held = useContext(FlowContext)
  const canvas = <Canvas {...props as unknown as FlowProps} />
  return held ? canvas : <FlowProvider>{canvas}</FlowProvider>
}

/** What is the canvas's of what it was given, and what goes on its element. */
function split(props: FlowProps) {
  const {
    nodes, edges, nodeTypes, edgeTypes, edgesFocusable = false, connectionLineComponent, defaultViewport, ariaLabelConfig, onInit, children, className,
    minZoom = DEFAULTS.minZoom, maxZoom = DEFAULTS.maxZoom, nodesDraggable = true, nodesConnectable = true,
    snapToGrid = false, snapGrid = DEFAULTS.snapGrid, connectionRadius = DEFAULTS.connectionRadius, onlyRenderVisibleElements = false,
    onNodesChange, onEdgesChange, onViewportChange, onSelectionChange, onPaneClick, onPaneContextMenu, onSelectionContextMenu,
    onNodeMouseEnter, onNodeMouseLeave, onNodeClick, onNodeDoubleClick, onNodeContextMenu, onNodeDragStart, onNodeDragStop,
    onEdgeClick, onEdgeDoubleClick, onEdgeContextMenu, onConnectStart, onConnect, onConnectEnd, onReconnectStart, onReconnect, onReconnectEnd,
    ...rest
  } = props
  const handlers: FlowHandlers = {
    minZoom, maxZoom, nodesDraggable, nodesConnectable, snapToGrid, snapGrid, connectionRadius, onlyRenderVisibleElements,
    onNodesChange, onEdgesChange, onViewportChange, onSelectionChange, onPaneClick, onPaneContextMenu, onSelectionContextMenu,
    onNodeMouseEnter, onNodeMouseLeave, onNodeClick, onNodeDoubleClick, onNodeContextMenu, onNodeDragStart, onNodeDragStop,
    onEdgeClick, onEdgeDoubleClick, onEdgeContextMenu, onConnectStart, onConnect, onConnectEnd, onReconnectStart, onReconnect, onReconnectEnd,
  }
  return {
    handlers, rest, className, children,
    canvas: { nodes, edges, nodeTypes, edgeTypes, edgesFocusable, connectionLineComponent, defaultViewport, ariaLabelConfig, onInit },
  }
}

function Canvas(props: FlowProps) {
  const { handlers, canvas, rest, className, children } = split(props)
  const { store, instance } = useHeld()
  const root = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const portal = useRef<HTMLDivElement>(null)
  const id = useId().replace(/\W/gu, '')
  const { nodes, edges, onInit, defaultViewport, ariaLabelConfig: said } = canvas
  const { onlyRenderVisibleElements: near, nodesDraggable, nodesConnectable } = handlers
  const opened = useRef(false)
  store.handlers = handlers

  // In this order, each before the first paint: the canvas and its size, what is on it, and
  // then whoever waits for both, which may still put the window elsewhere unseen.
  useLayoutEffect(() => {
    const element = root.current
    if (!element || !pane.current) return undefined
    store.setState({
      domNode: element, labelLayer: labels.current, portalLayer: portal.current,
      ...(defaultViewport ? { transform: transformOf(defaultViewport) } : {}),
    })
    const measure = () => store.setPane({ width: element.offsetWidth, height: element.offsetHeight })
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(element)
    const deaf = answerPane(store, pane.current)
    return () => { deaf(); observer?.disconnect(); store.reset(); opened.current = false }
    // Where it opens is asked once: after that the window is the person's.
  }, [store])
  useLayoutEffect(() => store.setNodes(nodes), [store, nodes])
  useLayoutEffect(() => store.setEdges(edges), [store, edges])
  useLayoutEffect(() => store.refreshRegion(), [store, near])
  useLayoutEffect(() => {
    if (opened.current) return
    opened.current = true
    onInit?.(instance)
  }, [onInit, instance])

  const describedBy = { node: `lv-flow__node-desc-${id}`, edge: `lv-flow__edge-desc-${id}` }
  return (
    <div
      {...rest} ref={root} className={classes('lv-flow', className)} data-testid="rf__wrapper" role="application"
      // A card off the window that takes the focus is scrolled to by the browser, which would shift the board under its own window.
      onScroll={(event) => { if (event.target === event.currentTarget) event.currentTarget.scrollTo?.({ top: 0, left: 0, behavior: 'instant' }) }}
    >
      <div className="lv-flow__renderer lv-flow__container">
        <div ref={pane} className="lv-flow__pane lv-flow__container draggable" onClick={onPane((event) => { store.handlers.onPaneClick?.(event); store.clearSelection() })} onContextMenu={onPane((event) => store.handlers.onPaneContextMenu?.(event))}>
          <Board>
            <EdgesLayer
              edgeTypes={canvas.edgeTypes} canvasId={id} near={near} focusable={canvas.edgesFocusable} reconnects={handlers.onReconnect !== undefined}
              describedBy={describedBy.edge}
            />
            <ConnectionLayer component={canvas.connectionLineComponent} />
            <div ref={labels} className="lv-flow__edgelabel-renderer" />
            <NodesLayer nodeTypes={canvas.nodeTypes} draggable={nodesDraggable} connectable={nodesConnectable} near={near} describedBy={describedBy.node} />
            <div ref={portal} className="lv-flow__viewport-portal" />
          </Board>
          <SelectionBox />
          <Marquee />
        </div>
      </div>
      {children}
      <SelectionTeller />
      <div id={describedBy.node} hidden>{said?.['node.a11yDescription.default']}</div>
      <div id={describedBy.edge} hidden>{said?.['edge.a11yDescription.default']}</div>
    </div>
  )
}

/** Only on the pane itself: a card or a line on it answers for itself. */
const onPane = (then: (event: ReactMouseEvent) => void) => (event: ReactMouseEvent) => { if (event.target === event.currentTarget) then(event) }

/** The one element that moves. Its place is written on it, never rendered. */
function Board({ children }: { children: ReactNode }) {
  const { store } = useHeld()
  const element = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    let held: FlowState['transform'] | undefined
    const put = ({ transform }: FlowState) => {
      if (!element.current || transform === held) return
      held = transform
      element.current.style.transform = cssTransform(transform)
    }
    put(store.getState())
    return store.subscribe(put)
  }, [store])
  return <div ref={element} className="lv-flow__viewport lv-flow__container">{children}</div>
}

/** Keeps an element over a rectangle of the pane, written on it. */
function useOver(element: RefObject<HTMLElement | null>, where: (state: FlowState) => { x: number; y: number; width: number; height: number } | undefined, on: boolean): void {
  const { store } = useHeld()
  const at = useRef(where)
  at.current = where
  useLayoutEffect(() => {
    if (!on) return undefined
    const put = (state: FlowState) => {
      const rect = at.current(state)
      const style = element.current?.style
      if (!rect || !style) return
      style.transform = `translate(${rect.x}px, ${rect.y}px)`
      style.width = `${rect.width}px`
      style.height = `${rect.height}px`
    }
    put(store.getState())
    return store.subscribe(put)
  }, [store, element, on])
}

/** The rectangle being drawn to select by. */
function Marquee() {
  const on = useFlowStore((state) => state.marquee !== null)
  const element = useRef<HTMLDivElement>(null)
  useOver(element, (state) => state.marquee ?? undefined, on)
  return on ? <div ref={element} className="lv-flow__selection" /> : null
}

/** What a marquee selected, in one box: any place in it moves them all, and has their menu. */
function SelectionBox() {
  const { store } = useHeld()
  const on = useFlowStore((state) => state.selectionBox && state.nodes.some(isSelected))
  const element = useRef<HTMLDivElement>(null)
  useOver(element, (state) => {
    const bounds = selectedBounds(state)
    const [x, y, zoom] = state.transform
    return bounds && { x: bounds.x * zoom + x, y: bounds.y * zoom + y, width: bounds.width * zoom, height: bounds.height * zoom }
  }, on)
  if (!on) return null
  return (
    <div className="lv-flow__nodesselection nopan">
      <div
        ref={element} className="lv-flow__nodesselection-rect"
        onPointerDown={(event) => { if (event.button === 0 && !event.ctrlKey) dragNodes(store, event.nativeEvent) }}
        onContextMenu={(event) => store.handlers.onSelectionContextMenu?.(event, store.getState().nodes.filter(isSelected))}
      />
    </div>
  )
}

const isSelected = (one: { selected?: boolean }) => one.selected === true
const sameItems = (a: readonly { id: string }[], b: readonly { id: string }[]) => a.length === b.length && a.every((one, i) => one.id === b[i].id)

/** Says which cards and lines are selected, once as the canvas opens and then whenever others are, or another asks. */
function SelectionTeller() {
  const { store } = useHeld()
  const nodes = useFlowStore((state) => state.nodes.filter(isSelected), sameItems)
  const edges = useFlowStore((state) => state.edges.filter(isSelected), sameItems)
  const { onSelectionChange } = store.handlers
  const last = useRef<OnSelectionChangeParams & { told: FlowHandlers['onSelectionChange'] } | undefined>(undefined)
  useEffect(() => {
    const held = last.current
    // As it opens this is rendered before the canvas's cards come: to say then that nothing is
    // selected would be to unselect what is, so the first time it is what the canvas holds now.
    const { nodes: cards, edges: lines } = store.getState()
    const now = held ? { nodes, edges } : { nodes: cards.filter(isSelected), edges: lines.filter(isSelected) }
    if (held && held.told === onSelectionChange && sameItems(held.nodes, now.nodes) && sameItems(held.edges, now.edges)) return
    last.current = { ...now, told: onSelectionChange }
    onSelectionChange?.(now)
  }, [store, nodes, edges, onSelectionChange])
  return null
}
