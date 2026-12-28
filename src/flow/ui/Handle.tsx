// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Where a line may be drawn from or to: the middle of one side of its card. */
import { memo, useContext, useLayoutEffect, useRef } from 'react'
import type { HTMLAttributes, PointerEvent as ReactPointerEvent } from 'react'
import { placed } from '../handles'
import type { HandleSpec } from '../handles'
import { Position } from '../types'
import type { HandleType } from '../types'
import { classes } from './classes'
import { connectFrom } from './connect'
import { NodeIdContext, useHeld } from './context'

export type HandleProps = Omit<HTMLAttributes<HTMLDivElement>, 'id'> & {
  type?: HandleType
  position?: Position
  id?: string
  isConnectable?: boolean
}

export const Handle = memo(function Handle({ type = 'source', position = Position.Top, id, isConnectable = true, className, ...rest }: HandleProps) {
  const { store } = useHeld()
  const nodeId = useContext(NodeIdContext)
  const element = useRef<HTMLDivElement>(null)
  const spec = useRef<HandleSpec | undefined>(undefined)

  useLayoutEffect(() => {
    if (nodeId === null) return undefined
    const mine: HandleSpec = { nodeId, id: id ?? null, type, position, accepts: isConnectable, element: element.current ?? undefined }
    spec.current = mine
    store.handles.add(mine)
    return () => { store.handles.delete(mine) }
  }, [store, nodeId, id, type, position, isConnectable])

  const press = (event: ReactPointerEvent) => {
    const node = nodeId === null ? undefined : store.getState().nodeLookup.get(nodeId)
    // Shift is a selection, and it has been taken for one already.
    if (event.button !== 0 || !isConnectable || !spec.current || !node) return
    connectFrom(store, event.nativeEvent, placed(spec.current, node))
  }

  return (
    <div
      ref={element}
      data-handleid={id}
      data-nodeid={nodeId ?? undefined}
      data-handlepos={position}
      className={classes('lv-flow__handle', `lv-flow__handle-${position}`, 'nodrag nopan', type, isConnectable && 'connectable', className)}
      onPointerDown={press}
      {...rest}
    />
  )
})
