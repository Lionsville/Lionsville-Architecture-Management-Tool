// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The four sides and four corners a card is made larger or smaller by. */
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { rectOf } from '../bounds'
import { resized, snapped } from '../resize'
import type { ResizeSide } from '../resize'
import type { NodeChange, Rect } from '../types'
import { toBoard } from '../viewport'
import { classes } from './classes'
import { useFlowStore, useHeld } from './context'
import { follow, inPane } from './follow'
import { useNodeId } from './NodesLayer'

const SIDES: readonly ResizeSide[][] = [['top'], ['right'], ['bottom'], ['left']]
const CORNERS: readonly ResizeSide[][] = [['top', 'left'], ['top', 'right'], ['bottom', 'left'], ['bottom', 'right']]

export type NodeResizerProps = {
  isVisible?: boolean
  minWidth?: number
  minHeight?: number
  maxWidth?: number
  maxHeight?: number
  lineStyle?: CSSProperties
  handleStyle?: CSSProperties
  /** The card's rectangle as it was let go; every step before it is a change like a drag's. */
  onResizeEnd?(event: PointerEvent, rect: Rect): void
}

export function NodeResizer({ isVisible = true, ...rest }: NodeResizerProps) {
  return isVisible ? <Controls {...rest} /> : null
}

function Controls({ minWidth = 10, minHeight = 10, maxWidth = Infinity, maxHeight = Infinity, lineStyle, handleStyle, onResizeEnd }: Omit<NodeResizerProps, 'isVisible'>) {
  const { store } = useHeld()
  const id = useNodeId()
  // Far off a corner keeps its size on screen; close up it grows with its card.
  const scale = useFlowStore((state) => Math.max(1 / state.transform[2], 1))

  const press = (sides: ResizeSide[]) => (event: ReactPointerEvent) => {
    const node = id === null ? undefined : store.getState().nodeLookup.get(id)
    if (event.button !== 0 || !node) return
    const start = rectOf(node)
    const at = (move: PointerEvent) => {
      const point = toBoard(inPane(store, move), store.getState().transform)
      return store.handlers.snapToGrid ? snapped(point, store.handlers.snapGrid) : point
    }
    const origin = at(event.nativeEvent)
    let rect = start
    const tell = (resizing: boolean) => {
      const { x, y, width, height } = rect
      const changes: NodeChange[] = [{ type: 'dimensions', id: node.id, dimensions: { width, height }, resizing }]
      if (x !== node.position.x || y !== node.position.y) changes.unshift({ type: 'position', id: node.id, position: { x, y } })
      store.tellNodes(changes)
    }
    follow(store, event.nativeEvent, {
      onMove: (move) => {
        const here = at(move)
        const next = resized(start, sides, { x: here.x - origin.x, y: here.y - origin.y }, { minWidth, minHeight, maxWidth, maxHeight })
        if (next.x === rect.x && next.y === rect.y && next.width === rect.width && next.height === rect.height) return
        rect = next
        tell(true)
      },
      onEnd: (move) => { tell(false); onResizeEnd?.(move, rect) },
      onCancel: () => { rect = start; store.tellNodes([{ type: 'position', id: node.id, position: node.position }]); tell(false) },
    })
  }

  return (
    <>
      {SIDES.map((sides) => (
        <div key={sides.join()} className={classes('lv-flow__resize-control nodrag', ...sides, 'line')} style={lineStyle} onPointerDown={press(sides)} />
      ))}
      {CORNERS.map((sides) => (
        <div key={sides.join()} className={classes('lv-flow__resize-control nodrag', ...sides, 'handle')} style={{ ...handleStyle, scale }} onPointerDown={press(sides)} />
      ))}
    </>
  )
}
