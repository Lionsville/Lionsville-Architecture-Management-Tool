// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** A line in hand: drawn from a handle, or an end of one that is there taken to another card. */
import { landingAt, OPPOSITE, reachAt } from '../handles'
import type { FlowStore } from '../store'
import type { Connection, ConnectionState, Edge, Handle, InternalNode, XYPosition } from '../types'
import { toBoard } from '../viewport'
import { edgePanning, follow, inPane } from './follow'

/** The end that stays, and who is told. */
export type LineInHand = {
  handle: Handle
  onStart(event: PointerEvent): void
  onConnect(connection: Connection): void
  onEnd(event: PointerEvent, state: ConnectionState): void
  /** Broken off: nothing landed and nobody is asked. */
  onCancel?(): void
}

function connectionOf(from: Handle, to: Handle): Connection {
  const [source, target] = from.type === 'source' ? [from, to] : [to, from]
  return { source: source.nodeId, sourceHandle: source.id, target: target.nodeId, targetHandle: target.id }
}

export function drawLine(store: FlowStore, down: PointerEvent, { handle: from, onStart, onConnect, onEnd, onCancel }: LineInHand): void {
  const fromNode = store.getState().nodeLookup.get(from.nodeId)
  if (!fromNode) return
  let pointer = inPane(store, down)
  let marked: Element | undefined
  let stopPanning: (() => void) | undefined

  // Marked on the element: a class through React would ask every handle on the board on every move.
  const mark = (element: Element | undefined) => {
    if (element === marked) return
    marked?.classList.remove('connectingto', 'valid')
    element?.classList.add('connectingto', 'valid')
    marked = element
  }
  const update = () => {
    const { transform, nodeLookup } = store.getState()
    const at = toBoard(pointer, transform)
    const landing = landingAt(at, nodeLookup, store.handles, from, reachAt(store.handlers.connectionRadius, transform[2]))
    mark(landing?.spec?.element)
    store.setState({ connection: stateOf(from, fromNode, at, landing?.handle, landing?.node) })
  }
  const finish = (): ConnectionState | null => {
    stopPanning?.()
    mark(undefined)
    const { connection, domNode } = store.getState()
    if (domNode) delete domNode.dataset.connecting
    store.setState({ connection: null })
    return connection
  }

  follow(store, down, {
    onStart: (event) => {
      // Said on the canvas, for a stylesheet to bring up what a line may land on.
      const { domNode } = store.getState()
      if (domNode) domNode.dataset.connecting = 'true'
      onStart(event)
      stopPanning = edgePanning(store, () => pointer, update)
    },
    onMove: (event) => {
      pointer = inPane(store, event)
      update()
    },
    onEnd: (event) => {
      const last = finish()
      if (!last) return
      if (last.isValid && last.toHandle) onConnect(connectionOf(from, last.toHandle))
      onEnd(event, last)
    },
    onCancel: () => { finish(); onCancel?.() },
  })
}

function stateOf(from: Handle, fromNode: InternalNode, at: XYPosition, toHandle: Handle | undefined, toNode: InternalNode | undefined): ConnectionState {
  return {
    isValid: toHandle ? true : toNode ? false : null,
    from: { x: from.x, y: from.y }, fromPosition: from.position, fromHandle: from, fromNode,
    to: toHandle ? { x: toHandle.x, y: toHandle.y } : at,
    toPosition: toHandle?.position ?? OPPOSITE[from.position],
    toHandle: toHandle ?? null, toNode: toNode ?? null,
  }
}

/** Draws a new line from a handle. */
export function connectFrom(store: FlowStore, down: PointerEvent, handle: Handle): void {
  drawLine(store, down, {
    handle,
    onStart: (event) => store.handlers.onConnectStart?.(event, { nodeId: handle.nodeId, handleId: handle.id, handleType: handle.type }),
    onConnect: (connection) => store.handlers.onConnect?.(connection),
    onEnd: (event, state) => store.handlers.onConnectEnd?.(event, state),
  })
}

/** Takes the other end of a line, `stays` staying where it is. The end that stays keeps the handle its line named, or none. */
export function reconnect(store: FlowStore, down: PointerEvent, edge: Edge, stays: Handle, told: { onStart(): void; onEnd(): void }): void {
  drawLine(store, down, {
    handle: stays,
    onStart: told.onStart,
    onConnect: (connection) => store.handlers.onReconnect?.(edge, connection),
    onCancel: told.onEnd,
    onEnd: (event, state) => {
      told.onEnd()
      store.handlers.onReconnectEnd?.(event, edge, stays.type, state)
    },
  })
}
