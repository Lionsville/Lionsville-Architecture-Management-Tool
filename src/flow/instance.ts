// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** What a component asks a canvas for and tells it to do: `useFlow`, without React. */
import { getNodesBounds } from './bounds'
import type { FlowStore } from './store'
import type { Edge, FitViewOptions, InternalNode, Node, Rect, SmoothOptions, Viewport, XYPosition } from './types'
import { centredOn, clamp, framing, toBoard, toPane, viewportOf, zoomedAbout } from './viewport'

export type FlowInstance<N extends Node = Node, E extends Edge = Edge> = {
  getNodes(): N[]
  getNode(id: string): N | undefined
  getInternalNode(id: string): InternalNode<N> | undefined
  getEdges(): E[]
  getEdge(id: string): E | undefined
  /** Round these cards, each at the size it goes by. */
  getNodesBounds(nodes: readonly (Node | string)[]): Rect
  getViewport(): Viewport
  getZoom(): number
  /** The board to this place. As given: a caller that frames a print is not held to the range a person zooms in. */
  setViewport(viewport: Viewport, options?: SmoothOptions): Promise<boolean>
  /** To this zoom, about the middle of the window. */
  zoomTo(zoom: number, options?: SmoothOptions): Promise<boolean>
  /** This point of the board to the middle of the window. */
  setCenter(x: number, y: number, options?: SmoothOptions & { zoom?: number }): Promise<boolean>
  fitBounds(bounds: Rect, options?: SmoothOptions & { padding?: number }): Promise<boolean>
  /** Frames cards, drawn or not. On a canvas not there yet, or whose cards are not, it frames them when they are. */
  fitView(options?: FitViewOptions): Promise<boolean>
  /** From the page (`clientX`, `clientY`) to the board, and back. */
  screenToFlowPosition(at: XYPosition): XYPosition
  flowToScreenPosition(at: XYPosition): XYPosition
}

export function flowInstance(store: FlowStore): FlowInstance {
  const { getState } = store
  const range = () => ({ minZoom: store.handlers.minZoom, maxZoom: store.handlers.maxZoom })
  const corner = (): XYPosition => {
    const box = getState().domNode?.getBoundingClientRect()
    return { x: box?.left ?? 0, y: box?.top ?? 0 }
  }
  const internal = (node: Node | string): Node | undefined => {
    const id = typeof node === 'string' ? node : node.id
    return getState().nodeLookup.get(id) ?? (typeof node === 'string' ? undefined : node)
  }
  const frame = (bounds: Rect, { padding, duration, ...held }: FitViewOptions): Promise<boolean> => {
    const own = range()
    const viewport = framing(bounds, getState(), { minZoom: held.minZoom ?? own.minZoom, maxZoom: held.maxZoom ?? own.maxZoom }, padding)
    return viewport ? store.moveTo(viewport, { duration }) : Promise.resolve(false)
  }

  const fitView = (options: FitViewOptions = {}): Promise<boolean> => {
    const { nodeLookup, width } = getState()
    const asked = options.nodes ? options.nodes.flatMap(({ id }) => nodeLookup.get(id) ?? []) : [...nodeLookup.values()]
    if (width > 0 && asked.length > 0) return frame(getNodesBounds(asked), options)
    return whenThere(store, () => fitView(options), options.nodes)
  }

  return {
    getNodes: () => getState().nodes,
    getNode: (id) => getState().nodeLookup.get(id)?.internals.userNode,
    getInternalNode: (id) => getState().nodeLookup.get(id),
    getEdges: () => getState().edges,
    getEdge: (id) => getState().edges.find((edge) => edge.id === id),
    getNodesBounds: (nodes) => getNodesBounds(nodes.flatMap((node) => internal(node) ?? [])),
    getViewport: () => viewportOf(getState().transform),
    getZoom: () => getState().transform[2],
    setViewport: (viewport, options) => store.moveTo(viewport, options),
    zoomTo: (zoom, options) => {
      const { transform, width, height } = getState()
      const { minZoom, maxZoom } = range()
      return store.moveTo(viewportOf(zoomedAbout(transform, { x: width / 2, y: height / 2 }, clamp(zoom, minZoom, maxZoom))), options)
    },
    setCenter: (x, y, options = {}) => {
      const { minZoom, maxZoom } = range()
      return store.moveTo(centredOn({ x, y }, getState(), clamp(options.zoom ?? getState().transform[2], minZoom, maxZoom)), options)
    },
    fitBounds: (bounds, options = {}) => frame(bounds, options),
    fitView,
    screenToFlowPosition: (at) => {
      const { x, y } = corner()
      return toBoard({ x: at.x - x, y: at.y - y }, getState().transform)
    },
    flowToScreenPosition: (at) => {
      const { x, y } = corner()
      const pane = toPane(at, getState().transform)
      return { x: pane.x + x, y: pane.y + y }
    },
  }
}

/** How long a fit asked for ahead of its cards is still wanted. */
const PATIENCE_MS = 5000

/**
 * Runs `fit` once the canvas has a size and the cards it names, a frame after they came,
 * so that a board framing itself as it opens has done so and this is the last word. The
 * latest one asked for is the only one.
 */
function whenThere(store: FlowStore, fit: () => Promise<boolean>, nodes: FitViewOptions['nodes']): Promise<boolean> {
  store.forgetFit?.()
  return new Promise((resolve) => {
    const until = Date.now() + PATIENCE_MS
    const forget = (answer: Promise<boolean> | boolean) => {
      stop()
      store.forgetFit = undefined
      resolve(answer)
    }
    const stop = store.subscribe(({ width, nodeLookup }) => {
      if (Date.now() > until) { forget(false); return }
      const there = nodes ? nodes.some(({ id }) => nodeLookup.has(id)) : nodeLookup.size > 0
      if (!(width > 0) || !there) return
      stop()
      requestAnimationFrame(() => {
        if (store.forgetFit === dismiss) forget(fit())
      })
    })
    const dismiss = () => forget(false)
    store.forgetFit = dismiss
  })
}
