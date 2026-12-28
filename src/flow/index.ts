// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The canvas (ADR-0053): cards and lines on a board, and a window over it that pans and
 * zooms. It knows React and rectangles, and nothing of the model: what a card means is
 * whoever draws it.
 *
 * The files at the root compute and have no React in them; `ui/` draws and listens.
 */
export { getNodesBounds } from './bounds'
export { applyEdgeChanges, applyNodeChanges } from './changes'
export type { FlowInstance } from './instance'
export { getBezierPath, getSmoothStepPath, getStraightPath, stepPoints } from './paths'
export type { FlowState } from './store'
export { MarkerType, Position } from './types'
export type {
  Connection, ConnectionLineComponentProps, Edge, EdgeChange, EdgeProps, EdgeTypes, FinalConnectionState, InternalNode, Node, NodeChange,
  NodePositionChange, NodeProps, NodeTypes, OnSelectionChangeParams, Rect, Viewport, XYPosition,
} from './types'
export { Background } from './ui/Background'
export { FlowProvider, useFlow, useFlowStore, useFlowStoreApi, useInternalNode, useNodes, useViewport } from './ui/context'
export { BaseEdge, EdgeLabelRenderer, ViewportPortal } from './ui/EdgesLayer'
export { Flow } from './ui/Flow'
export type { FlowProps } from './ui/Flow'
export { Handle } from './ui/Handle'
export { MiniMap } from './ui/MiniMap'
export type { MapRegion } from './ui/MiniMap'
export { NodeResizer } from './ui/NodeResizer'
export { Panel } from './ui/Panel'
