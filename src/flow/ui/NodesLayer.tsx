// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The cards. */
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { meets, rectOf } from '../bounds'
import type { FlowStore } from '../store'
import type { InternalNode, Node, NodeProps, NodeTypes } from '../types'
import { classes } from './classes'
import { NodeIdContext, useFlowStore, useHeld } from './context'
import { dragNodes } from './dragNodes'

/** The card drawn for a type nobody registered: its `label`, if it has one. */
function PlainNode({ data }: NodeProps) {
  return <div className="lv-flow__plain">{typeof data.label === 'string' ? data.label : null}</div>
}

/** One observer for every card: the browser answers for all that changed at once. */
function useSizes(store: FlowStore): ResizeObserver | undefined {
  const [observer] = useState(() => (typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver((entries) => {
    store.observe(entries.flatMap(({ target }) => {
      const id = target.getAttribute('data-id')
      const { offsetWidth: width, offsetHeight: height } = target as HTMLElement
      return id === null ? [] : [{ id, size: { width, height } }]
    }))
  })))
  useEffect(() => () => observer?.disconnect(), [observer])
  return observer
}

type NodeViewProps = {
  node: InternalNode
  Drawing: ComponentType<NodeProps>
  draggable: boolean
  connectable: boolean
  dragging: boolean
  describedBy: string
  sizes: ResizeObserver | undefined
}

const NodeView = memo(function NodeView({ node, Drawing, draggable, connectable, dragging, describedBy, sizes }: NodeViewProps) {
  const { store } = useHeld()
  const element = useRef<HTMLDivElement>(null)
  const { id, data, type = 'default', measured, zIndex = 0 } = node
  const selected = node.selected ?? false
  const selectable = node.selectable ?? true
  const focusable = node.focusable ?? true

  useLayoutEffect(() => {
    const card = element.current
    if (!card || !sizes) return undefined
    sizes.observe(card)
    return () => sizes.unobserve(card)
  }, [sizes])

  // The drawing is kept through a drag: it is told everything but where its card is.
  const drawing = useMemo(() => (
    <Drawing
      id={id} data={data} type={type} width={measured.width} height={measured.height} zIndex={zIndex}
      selected={selected} dragging={dragging} selectable={selectable} draggable={draggable} isConnectable={connectable}
    />
  ), [Drawing, id, data, type, measured.width, measured.height, zIndex, selected, dragging, selectable, draggable, connectable])

  const tell = (name: 'onNodeMouseEnter' | 'onNodeMouseLeave' | 'onNodeContextMenu' | 'onNodeDoubleClick') =>
    (event: ReactMouseEvent) => store.handlers[name]?.(event, node.internals.userNode)
  const press = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as Element
    // A menu a card opened is its child in React and not on the page.
    if (event.button !== 0 || event.ctrlKey || !event.currentTarget.contains(target)) return
    if (!draggable || target.closest('.nodrag') !== null) return
    dragNodes(store, event.nativeEvent, id)
  }
  const click = (event: ReactMouseEvent) => {
    if (selectable) store.press('node', id, event.shiftKey)
    store.handlers.onNodeClick?.(event, node.internals.userNode)
  }

  return (
    <div
      ref={element}
      className={classes('lv-flow__node', `lv-flow__node-${type}`, draggable && 'nopan draggable', selectable && 'selectable', selected && 'selected', dragging && 'dragging', node.className)}
      style={{
        zIndex, transform: `translate(${node.position.x}px,${node.position.y}px)`,
        ...node.style, width: node.width, height: node.height,
      }}
      data-id={id}
      data-testid={`rf__node-${id}`}
      tabIndex={focusable ? 0 : undefined}
      role={focusable ? 'group' : undefined}
      aria-roledescription="node"
      aria-describedby={focusable ? describedBy : undefined}
      aria-label={node.ariaLabel}
      onPointerDown={press}
      onClick={click}
      onMouseEnter={tell('onNodeMouseEnter')}
      onMouseLeave={tell('onNodeMouseLeave')}
      onContextMenu={tell('onNodeContextMenu')}
      onDoubleClick={tell('onNodeDoubleClick')}
      {...node.domAttributes}
    >
      <NodeIdContext.Provider value={id}>{drawing}</NodeIdContext.Provider>
    </div>
  )
})

export const NodesLayer = memo(function NodesLayer({ nodeTypes, draggable, connectable, near, describedBy }: {
  nodeTypes: NodeTypes | undefined
  draggable: boolean
  connectable: boolean
  /** Draw only what is near the window. */
  near: boolean
  describedBy: string
}) {
  const { store } = useHeld()
  const lookup = useFlowStore((state) => state.nodeLookup)
  const region = useFlowStore((state) => state.region)
  const dragging = useFlowStore((state) => state.dragging)
  const sizes = useSizes(store)
  const drawn = useMemo(() => {
    const all = [...lookup.values()]
    if (!near) return all
    // A card in hand stays, wherever it is taken.
    return all.filter((node) => (region !== undefined && meets(rectOf(node), region)) || dragging.has(node.id))
  }, [lookup, region, dragging, near])
  const typeOf = (node: Node) => (nodeTypes?.[node.type ?? 'default'] ?? PlainNode) as ComponentType<NodeProps>

  return (
    <div className="lv-flow__nodes">
      {drawn.map((node) => (
        <NodeView
          key={node.id} node={node} Drawing={typeOf(node)} dragging={dragging.has(node.id)} describedBy={describedBy} sizes={sizes}
          draggable={node.draggable ?? draggable} connectable={node.connectable ?? connectable}
        />
      ))}
    </div>
  )
})

/** The card this is drawn on, where it is on one. */
export const useNodeId = (): string | null => useContext(NodeIdContext)
