// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** What a gesture did, applied to a list of cards or lines: what did not change keeps its object, and a list none of which did is the list. */
import type { Edge, EdgeChange, Node, NodeChange, SelectionChange } from './types'

function applied<T extends { id: string }, C extends { id: string; type: string }>(
  changes: readonly C[], items: T[], one: (item: T, change: C) => T,
): T[] {
  if (changes.length === 0) return items
  const byId = new Map<string, C[]>()
  for (const change of changes) {
    const held = byId.get(change.id)
    if (held) held.push(change)
    else byId.set(change.id, [change])
  }
  let touched = false
  const next: T[] = []
  for (const item of items) {
    const mine = byId.get(item.id)
    if (!mine) { next.push(item); continue }
    if (mine.some((change) => change.type === 'remove')) { touched = true; continue }
    const changed = mine.reduce(one, item)
    if (changed !== item) touched = true
    next.push(changed)
  }
  return touched ? next : items
}

function selecting<T extends { selected?: boolean }>(item: T, change: SelectionChange): T {
  return (item.selected ?? false) === change.selected ? item : { ...item, selected: change.selected }
}

function nodeAfter<N extends Node>(node: N, change: NodeChange): N {
  if (change.type === 'select') return selecting(node, change)
  if (change.type === 'position') {
    return {
      ...node,
      ...(change.position ? { position: change.position } : {}),
      ...(change.dragging !== undefined ? { dragging: change.dragging } : {}),
    }
  }
  if (change.type === 'dimensions') {
    const { width, height } = change.dimensions
    return { ...node, width, height, measured: { width, height }, ...(change.resizing !== undefined ? { resizing: change.resizing } : {}) }
  }
  return node
}

export function applyNodeChanges<N extends Node>(changes: readonly NodeChange[], nodes: N[]): N[] {
  return applied<N, NodeChange>(changes, nodes, nodeAfter)
}

export function applyEdgeChanges<E extends Edge>(changes: readonly EdgeChange[], edges: E[]): E[] {
  return applied<E, EdgeChange>(changes, edges, (edge, change) => (change.type === 'select' ? selecting(edge, change) : edge))
}

/** The changes that leave exactly `wanted` selected. */
export function selectionChanges(items: readonly { id: string; selected?: boolean }[], wanted: ReadonlySet<string>): SelectionChange[] {
  return items
    .filter((item) => (item.selected ?? false) !== wanted.has(item.id))
    .map((item) => ({ type: 'select', id: item.id, selected: wanted.has(item.id) }))
}
