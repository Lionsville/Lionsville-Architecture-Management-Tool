// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Moving cards: the one pressed, or every one selected with it. */
import { snapped } from '../resize'
import type { FlowStore } from '../store'
import type { Node, NodePositionChange, XYPosition } from '../types'
import { toBoard } from '../viewport'
import { edgePanning, follow, inPane } from './follow'

const NOBODY: ReadonlySet<string> = new Set()

/** What a press on this card moves: what is selected where it is one of them, else it alone. */
function moved(store: FlowStore, pressed: string | undefined): Node[] {
  const { nodeLookup } = store.getState()
  const card = pressed === undefined ? undefined : nodeLookup.get(pressed)
  const nodes = card && !card.selected ? [card] : [...nodeLookup.values()].filter((node) => node.selected)
  return nodes.map((node) => node.internals.userNode).filter((node) => node.draggable ?? store.handlers.nodesDraggable)
}

/** Follows a press on a card, or with no card on the box round what a marquee selected. */
export function dragNodes(store: FlowStore, down: PointerEvent, pressed?: string): void {
  const { handlers } = store
  const origin = toBoard(inPane(store, down), store.getState().transform)
  let nodes: Node[] = []
  let at: XYPosition[] = []
  let asked: XYPosition | undefined
  let pointer: XYPosition = inPane(store, down)
  let stopPanning: (() => void) | undefined

  const changes = (dragging: boolean): NodePositionChange[] => nodes.map((node, i) => ({ type: 'position', id: node.id, position: at[i], dragging }))
  const now = (): Node[] => nodes.map((node, i) => ({ ...(store.getState().nodeLookup.get(node.id)?.internals.userNode ?? node), position: at[i] }))
  const lead = () => Math.max(0, nodes.findIndex((node) => node.id === pressed))

  const update = () => {
    const here = toBoard(pointer, store.getState().transform)
    const first = nodes[lead()].position
    let to = { x: first.x + here.x - origin.x, y: first.y + here.y - origin.y }
    // The one in hand goes to the grid and the rest keep their places beside it.
    if (handlers.snapToGrid) to = snapped(to, handlers.snapGrid)
    if (asked && asked.x === to.x && asked.y === to.y) return
    asked = to
    const by = { x: to.x - first.x, y: to.y - first.y }
    at = nodes.map((node) => ({ x: node.position.x + by.x, y: node.position.y + by.y }))
    const said = changes(true)
    store.tellNodes(said)
    // Whoever is told may put a card on a guide by writing the position it was given.
    at = said.map((change, i) => change.position ?? at[i])
  }
  const finish = () => {
    stopPanning?.()
    store.setState({ dragging: NOBODY })
  }

  follow(store, down, {
    onStart: (event) => {
      if (pressed !== undefined) {
        const card = store.getState().nodeLookup.get(pressed)
        if (card && !card.selected && card.selectable !== false) store.press('node', pressed, false)
      }
      nodes = moved(store, pressed)
      if (nodes.length === 0) { store.beginGesture(undefined); return }
      at = nodes.map((node) => node.position)
      store.setState({ dragging: new Set(nodes.map((node) => node.id)) })
      handlers.onNodeDragStart?.(event, nodes[lead()], nodes)
      stopPanning = edgePanning(store, () => pointer, update)
    },
    onMove: (event) => {
      if (nodes.length === 0) return
      pointer = inPane(store, event)
      update()
    },
    onEnd: (event) => {
      finish()
      store.tellNodes(changes(false))
      const last = now()
      store.handlers.onNodeDragStop?.(event, last[lead()], last)
    },
    onCancel: () => {
      finish()
      at = nodes.map((node) => node.position)
      store.tellNodes(changes(false))
    },
  })
}
