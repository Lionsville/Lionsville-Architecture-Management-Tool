// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the canvas is given and what it says back.
 *
 * It knows cards with a place and a size, lines between them, and a window over
 * both. It knows no model: what a card or a line means is in its `data`, which
 * the canvas hands to whoever draws it and never reads — but for a line's
 * `waypoints`, which say where it runs.
 */
import type { ComponentType, CSSProperties, HTMLAttributes, MouseEvent as ReactMouseEvent, SVGAttributes } from 'react'

export type XYPosition = { x: number; y: number }
export type Dimensions = { width: number; height: number }
export type Rect = XYPosition & Dimensions
/** Where the board stands in the window: a point `p` of the board is drawn at `p * zoom + (x, y)`. */
export type Viewport = XYPosition & { zoom: number }
/** The same three numbers as the store holds them. */
export type Transform = readonly [x: number, y: number, zoom: number]

export const Position = { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' } as const
export type Position = (typeof Position)[keyof typeof Position]

export const MarkerType = { Arrow: 'arrow', ArrowClosed: 'arrowclosed' } as const
export type MarkerType = (typeof MarkerType)[keyof typeof MarkerType]

/** An arrowhead: its size is in widths of the line it ends. */
export type EdgeMarker = { type: MarkerType; color?: string; width?: number; height?: number }

type Data = Record<string, unknown>

export type Node<D extends Data = Data, T extends string | undefined = string | undefined> = {
  id: string
  position: XYPosition
  data: D
  type?: T
  /** What a card declares is what it is: lines and fits go by it, drawn or not. */
  width?: number
  height?: number
  /** A size known from elsewhere, before the declared one. */
  measured?: Partial<Dimensions>
  selected?: boolean
  dragging?: boolean
  resizing?: boolean
  draggable?: boolean
  selectable?: boolean
  connectable?: boolean
  focusable?: boolean
  zIndex?: number
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  domAttributes?: HTMLAttributes<HTMLDivElement>
}

export type Edge<D extends Data = Data, T extends string | undefined = string | undefined> = {
  id: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
  data?: D
  type?: T
  selected?: boolean
  selectable?: boolean
  focusable?: boolean
  /** Whether its ends may be taken hold of, or which of them. */
  reconnectable?: boolean | HandleType
  zIndex?: number
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  markerStart?: EdgeMarker
  markerEnd?: EdgeMarker
}

/** A card as the canvas holds it: with the size it goes by, settled. */
export type InternalNode<N extends Node = Node> = N & {
  measured: Dimensions
  internals: { positionAbsolute: XYPosition; userNode: N }
}

export type HandleType = 'source' | 'target'
export type Handle = { nodeId: string; id: string | null; type: HandleType; position: Position; x: number; y: number }

export type Connection = { source: string; target: string; sourceHandle: string | null; targetHandle: string | null }

/** A line in hand: from the end that stays to the pointer, or to the handle it would land on. */
export type ConnectionState = {
  /** Whether a release now lands it; `null` with nothing near. */
  isValid: boolean | null
  from: XYPosition
  fromPosition: Position
  fromHandle: Handle
  fromNode: InternalNode
  to: XYPosition
  toPosition: Position
  toHandle: Handle | null
  toNode: InternalNode | null
}
export type FinalConnectionState = ConnectionState

export type NodePositionChange = { type: 'position'; id: string; position?: XYPosition; dragging?: boolean }
export type NodeDimensionChange = { type: 'dimensions'; id: string; dimensions: Dimensions; resizing?: boolean }
export type SelectionChange = { type: 'select'; id: string; selected: boolean }
export type RemoveChange = { type: 'remove'; id: string }
export type NodeChange = NodePositionChange | NodeDimensionChange | SelectionChange | RemoveChange
export type EdgeChange = SelectionChange | RemoveChange

export type OnSelectionChangeParams = { nodes: Node[]; edges: Edge[] }

/** What a card's drawing is given. Not where it stands: a card dragged draws its content once. */
export type NodeProps<N extends Node = Node> = {
  id: string
  data: N['data']
  type: string
  width: number
  height: number
  selected: boolean
  dragging: boolean
  selectable: boolean
  draggable: boolean
  isConnectable: boolean
  zIndex: number
}

export type EdgeProps<E extends Edge = Edge> = {
  id: string
  source: string
  target: string
  type: string
  data?: E['data']
  selected: boolean
  style?: CSSProperties
  /** Where its handles are, or the two sides that face each other. */
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourcePosition: Position
  targetPosition: Position
  markerStart?: string
  markerEnd?: string
}

// A registry holds drawings of different data under one name each; what each takes is between it and its cards.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeTypes = Record<string, ComponentType<NodeProps & { data: any; type: any }>>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EdgeTypes = Record<string, ComponentType<EdgeProps & { data?: any; type: any }>>

export type ConnectionLineComponentProps = {
  fromX: number
  fromY: number
  toX: number
  toY: number
  fromPosition: Position
  toPosition: Position
  fromNode: InternalNode
  toNode: InternalNode | null
  connectionStatus: 'valid' | 'invalid' | null
}

export type SmoothOptions = { /** In milliseconds; absent or 0 is at once, and so is any for a person who asked for less motion. */ duration?: number }
export type FitViewOptions = SmoothOptions & {
  /** The cards to frame; absent, all of them. */
  nodes?: readonly { id: string }[]
  /** Room round them, as a share of their size. */
  padding?: number
  minZoom?: number
  maxZoom?: number
}

/** What a screen reader is told a card and a line answer to. */
export type AriaLabelConfig = {
  'node.a11yDescription.default'?: string
  'edge.a11yDescription.default'?: string
}

type NodeHandler<N, E> = (event: E, node: N) => void
type EdgeHandler<E> = (event: ReactMouseEvent, edge: E) => void
type NodeDragHandler<N> = (event: MouseEvent, node: N, nodes: N[]) => void

/** What a canvas is told to allow and whom it tells. Read at the moment of the gesture, never subscribed to. */
export type FlowHandlers<N extends Node = Node, E extends Edge = Edge> = {
  minZoom: number
  maxZoom: number
  nodesDraggable: boolean
  nodesConnectable: boolean
  snapToGrid: boolean
  snapGrid: readonly [number, number]
  /** How near a handle, on screen at 100%, a line in hand lands on it. */
  connectionRadius: number
  onlyRenderVisibleElements: boolean
  onNodesChange?: (changes: NodeChange[]) => void
  onEdgesChange?: (changes: EdgeChange[]) => void
  onViewportChange?: (viewport: Viewport) => void
  onSelectionChange?: (params: OnSelectionChangeParams) => void
  onPaneClick?: (event: ReactMouseEvent) => void
  onPaneContextMenu?: (event: ReactMouseEvent) => void
  onSelectionContextMenu?: (event: ReactMouseEvent, nodes: N[]) => void
  onNodeMouseEnter?: NodeHandler<N, ReactMouseEvent>
  onNodeMouseLeave?: NodeHandler<N, ReactMouseEvent>
  onNodeClick?: NodeHandler<N, ReactMouseEvent>
  onNodeDoubleClick?: NodeHandler<N, ReactMouseEvent>
  onNodeContextMenu?: NodeHandler<N, ReactMouseEvent>
  onNodeDragStart?: NodeDragHandler<N>
  onNodeDragStop?: NodeDragHandler<N>
  onEdgeClick?: EdgeHandler<E>
  onEdgeDoubleClick?: EdgeHandler<E>
  onEdgeContextMenu?: EdgeHandler<E>
  onConnectStart?: (event: MouseEvent, from: { nodeId: string; handleId: string | null; handleType: HandleType }) => void
  onConnect?: (connection: Connection) => void
  onConnectEnd?: (event: MouseEvent, state: FinalConnectionState) => void
  /** `stays` is the end that stays put; the other is in hand. */
  onReconnectStart?: (event: ReactMouseEvent, edge: E, stays: HandleType) => void
  onReconnect?: (edge: E, connection: Connection) => void
  onReconnectEnd?: (event: MouseEvent, edge: E, stays: HandleType, state: FinalConnectionState) => void
}

/** The attributes of the path a line is drawn with. */
export type PathAttributes = Omit<SVGAttributes<SVGPathElement>, 'd' | 'path'>
