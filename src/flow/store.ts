// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What a canvas holds, outside React.
 *
 * The cards and lines are the caller's: a gesture reports a change and the caller hands
 * back the list with it. The window over them is the canvas's own. A card that comes back
 * as the same object is the same card here too, so whoever draws one is asked again only
 * when it changed — and a pan changes none of them.
 */
import { boundsOf, rectOf, sizeOf } from './bounds'
import { selectionChanges } from './changes'
import type { HandleSpec } from './handles'
import type {
  ConnectionState, Dimensions, Edge, EdgeChange, FlowHandlers, InternalNode, Node, NodeChange, Rect, SmoothOptions, Transform, Viewport,
} from './types'
import { between, drawnRegion, shownRect, transformOf, viewportOf } from './viewport'

export type FlowState = {
  nodes: Node[]
  edges: Edge[]
  /** The cards by id, in the order they are drawn, each with the size it goes by. */
  nodeLookup: ReadonlyMap<string, InternalNode>
  transform: Transform
  /** The pane's size. The last one known, while it is not shown. */
  width: number
  height: number
  domNode: HTMLElement | null
  /** The part of the board to draw, on a canvas that draws only that. */
  region: Rect | undefined
  connection: ConnectionState | null
  /** The rectangle being drawn to select by, in the pane's pixels. */
  marquee: Rect | null
  /** Whether what a marquee selected still lies in one box, to be moved by any place in it. */
  selectionBox: boolean
  /** The cards being dragged. */
  dragging: ReadonlySet<string>
  /** Where labels and the caller's own layers are drawn, once the canvas is there. */
  labelLayer: HTMLElement | null
  portalLayer: HTMLElement | null
}

const NOBODY: ReadonlySet<string> = new Set()

const EMPTY: FlowState = {
  nodes: [], edges: [], nodeLookup: new Map(), transform: [0, 0, 1], width: 0, height: 0, domNode: null, region: undefined,
  connection: null, marquee: null, selectionBox: false, dragging: NOBODY, labelLayer: null, portalLayer: null,
}

export const DEFAULTS: FlowHandlers = {
  minZoom: 0.5, maxZoom: 2, nodesDraggable: true, nodesConnectable: true, snapToGrid: false, snapGrid: [15, 15], connectionRadius: 20,
  onlyRenderVisibleElements: false,
}

/** A size read off the page that is not the one the card declared, and the one it declared then. */
type Observed = { declared: Dimensions; size: Dimensions }

/** A size read off the page is in whole pixels: nearer than this it is the declared one. */
const SAME_SIZE = 1

const sameSize = (a: Dimensions, b: Dimensions, within = 0) => Math.abs(a.width - b.width) <= within && Math.abs(a.height - b.height) <= within

/** Whether a person asked their system for less motion. */
function lessMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export class FlowStore {
  /** What the canvas is told to do and whom it tells, as of its last render. */
  handlers: FlowHandlers = DEFAULTS
  /** The handles on the cards that are drawn. */
  readonly handles = new Set<HandleSpec>()
  /** A gesture that ended in a drag is followed by a click nobody made. */
  swallowClick = false
  /** Gives up a fit asked for before its cards were there (`instance.ts`). */
  forgetFit: (() => void) | undefined

  private state: FlowState = EMPTY
  private readonly listeners = new Set<(state: FlowState) => void>()
  private observed = new Map<string, Observed>()
  private gesture: (() => void) | undefined
  private stopMoving: (() => void) | undefined

  readonly getState = (): FlowState => this.state

  readonly subscribe = (listener: (state: FlowState) => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  readonly setState = (change: Partial<FlowState>): void => {
    this.state = { ...this.state, ...change }
    for (const listener of [...this.listeners]) listener(this.state)
  }

  // --- what the caller hands over -------------------------------------------------

  readonly setNodes = (nodes: Node[]): void => {
    if (nodes === this.state.nodes && this.state.nodeLookup.size > 0) return
    this.setState({ nodes, nodeLookup: this.lookupOf(nodes) })
  }

  readonly setEdges = (edges: Edge[]): void => {
    if (edges !== this.state.edges) this.setState({ edges })
  }

  private lookupOf(nodes: readonly Node[]): Map<string, InternalNode> {
    const held = this.state.nodeLookup
    const next = new Map<string, InternalNode>()
    for (const node of nodes) {
      const before = held.get(node.id)
      const measured = this.sizeNow(node)
      const same = before?.internals.userNode === node && sameSize(before.measured, measured)
      next.set(node.id, same ? before : { ...node, measured, internals: { positionAbsolute: node.position, userNode: node } })
    }
    return next
  }

  /** The declared size, unless the page drew this card at another while it declared this one. */
  private sizeNow(node: Node): Dimensions {
    const declared = sizeOf(node)
    const seen = this.observed.get(node.id)
    return seen && sameSize(seen.declared, declared) ? seen.size : declared
  }

  /** Sizes read off the page. One that says what the card declares changes nothing. */
  readonly observe = (sizes: readonly { id: string; size: Dimensions }[]): void => {
    let changed = false
    for (const { id, size } of sizes) {
      const node = this.state.nodeLookup.get(id)?.internals.userNode
      if (!node || !(size.width > 0) || !(size.height > 0)) continue
      const declared = sizeOf(node)
      const held = this.observed.get(id)
      if (sameSize(size, declared, SAME_SIZE - 0.001)) {
        if (this.observed.delete(id)) changed = true
      } else if (!held || !sameSize(held.size, size) || !sameSize(held.declared, declared)) {
        this.observed.set(id, { declared, size })
        changed = true
      }
    }
    if (changed) this.setState({ nodeLookup: this.lookupOf(this.state.nodes) })
  }

  readonly setPane = (size: Dimensions): void => {
    // A pane that is not shown has no size, and is asked where things are all the same.
    if (!(size.width > 0) || !(size.height > 0)) return
    if (size.width === this.state.width && size.height === this.state.height) return
    this.setState({ ...size, region: this.regionFor(this.state.transform, size) })
  }

  /** After the caller changed whether only what is near is drawn. */
  readonly refreshRegion = (): void => {
    const region = this.regionFor(this.state.transform, this.state)
    if (region !== this.state.region) this.setState({ region })
  }

  private regionFor(transform: Transform, pane: Dimensions): Rect | undefined {
    if (!this.handlers.onlyRenderVisibleElements) return undefined
    return drawnRegion(shownRect(transform, pane), this.state.region)
  }

  /** The canvas is gone, and the next one starts afresh. */
  readonly reset = (): void => {
    this.beginGesture(undefined)
    this.stopMoving?.()
    this.observed = new Map()
    this.swallowClick = false
    this.setState({ ...EMPTY })
  }

  // --- the window over the board ---------------------------------------------------

  /** Puts the board there now, whatever was moving it. */
  readonly setTransform = (transform: Transform): void => {
    this.stopMoving?.()
    this.put(transform)
  }

  private put(transform: Transform): void {
    const held = this.state.transform
    if (!transform.every(Number.isFinite)) return
    if (held[0] === transform[0] && held[1] === transform[1] && held[2] === transform[2]) return
    this.setState({ transform, region: this.regionFor(transform, this.state) })
    this.handlers.onViewportChange?.(viewportOf(transform))
  }

  /** Puts the board there, smoothly where a duration says so. Answers whether it got there. */
  readonly moveTo = (viewport: Viewport, { duration = 0 }: SmoothOptions = {}): Promise<boolean> => {
    const to = transformOf(viewport)
    if (!(duration > 0) || typeof requestAnimationFrame !== 'function' || lessMotion()) {
      this.setTransform(to)
      return Promise.resolve(true)
    }
    this.stopMoving?.()
    const from = this.state.transform
    return new Promise((resolve) => {
      let start: number | undefined
      let frame = 0
      const finish = (arrived: boolean) => {
        cancelAnimationFrame(frame)
        this.stopMoving = undefined
        resolve(arrived)
      }
      const step = (now: number) => {
        start ??= now
        const t = Math.min(1, (now - start) / duration)
        this.put(between(from, to, t))
        // Whoever was told may have moved the board itself, which ended this.
        if (this.stopMoving !== stop) return
        if (t >= 1) finish(true)
        else frame = requestAnimationFrame(step)
      }
      const stop = () => finish(false)
      this.stopMoving = stop
      frame = requestAnimationFrame(step)
    })
  }

  // --- gestures --------------------------------------------------------------------

  /** One gesture at a time: a new one ends the one before it. */
  readonly beginGesture = (stop: (() => void) | undefined): void => {
    const held = this.gesture
    this.gesture = stop
    held?.()
  }

  readonly tellNodes = (changes: NodeChange[]): void => {
    if (changes.length > 0) this.handlers.onNodesChange?.(changes)
  }

  readonly tellEdges = (changes: EdgeChange[]): void => {
    if (changes.length > 0) this.handlers.onEdgesChange?.(changes)
  }

  /** Leaves exactly these selected. */
  readonly select = (nodes: ReadonlySet<string>, edges: ReadonlySet<string>): void => {
    this.tellNodes(selectionChanges(this.state.nodes, nodes))
    this.tellEdges(selectionChanges(this.state.edges, edges))
  }

  readonly clearSelection = (): void => {
    if (this.state.selectionBox) this.setState({ selectionBox: false })
    this.select(NOBODY, NOBODY)
  }

  /** What a press on a card or a line selects: it alone, or with Shift it as well, or no longer. */
  readonly press = (kind: 'node' | 'edge', id: string, adding: boolean): void => {
    if (this.state.selectionBox) this.setState({ selectionBox: false })
    const items = kind === 'node' ? this.state.nodes : this.state.edges
    const item = items.find((one) => one.id === id)
    if (!item) return
    if (adding) {
      const change = [{ type: 'select' as const, id, selected: !item.selected }]
      if (kind === 'node') this.tellNodes(change)
      else this.tellEdges(change)
      return
    }
    // A card of several selected stays one of them: a press on it may be the start of moving them all.
    if (kind === 'node' && item.selected) return
    this.select(kind === 'node' ? new Set([id]) : NOBODY, kind === 'edge' ? new Set([id]) : NOBODY)
  }
}

/** The rectangle round what is selected. */
export function selectedBounds(state: FlowState): Rect | undefined {
  return boundsOf([...state.nodeLookup.values()].filter((node) => node.selected).map(rectOf))
}
