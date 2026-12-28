// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** A canvas for a test: its cards and lines held as a caller holds them, in a pane of a known size, and a hand to work it with. */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { act, fireEvent, render } from '@testing-library/react'
import { applyEdgeChanges, applyNodeChanges } from '../changes'
import type { Edge, Node, NodeProps } from '../types'
import { FlowProvider, useFlow } from '../ui/context'
import { Flow } from '../ui/Flow'
import type { FlowProps } from '../ui/Flow'
import type { FlowInstance } from '../instance'

export const PANE = { width: 1000, height: 600 }

/** jsdom lays nothing out: the canvas is told its size, and a card the size its style says. */
export function installPane(): void {
  for (const [name, side] of [['offsetWidth', 'width'], ['offsetHeight', 'height']] as const) {
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('lv-flow') ? PANE[side] : Number.parseFloat(this.style[side]) || 0 },
    })
  }
}

export const card = (id: string, x: number, y: number, extra: Partial<Node> = {}): Node => ({
  id, type: 'card', position: { x, y }, data: { name: id }, width: 100, height: 60, ...extra,
})
export const line = (source: string, target: string, extra: Partial<Edge> = {}): Edge => ({ id: `${source}-${target}`, source, target, ...extra })

export type Held = { flow: FlowInstance; nodes: Node[]; edges: Edge[]; draws: Map<string, number>; setNodes(nodes: Node[]): void }

export function mount(first: { nodes: Node[]; edges?: Edge[] } & Partial<FlowProps>) {
  const held = { draws: new Map() } as unknown as Held
  const { nodes: cards, edges: lines = [], children, onNodesChange, ...props } = first
  function Card({ id, data }: NodeProps) {
    held.draws.set(id, (held.draws.get(id) ?? 0) + 1)
    return <>{(data.drawn as (() => ReactNode) | undefined)?.() ?? String(data.name)}</>
  }
  const nodeTypes = { card: Card }
  function Board() {
    const [nodes, setNodes] = useState(cards)
    const [edges, setEdges] = useState(lines)
    Object.assign(held, { flow: useFlow(), nodes, edges, setNodes })
    return (
      <Flow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} minZoom={0.02} maxZoom={4} {...props}
        onNodesChange={(changes) => { onNodesChange?.(changes); setNodes((now) => applyNodeChanges(changes, now)) }}
        onEdgesChange={(changes) => setEdges((now) => applyEdgeChanges(changes, now))}
      >
        {children}
      </Flow>
    )
  }
  const view = render(<FlowProvider><Board /></FlowProvider>)
  return { ...view, held }
}

/** jsdom's `PointerEvent`, where it has one, is a mouse's: made of one so that a button and a place arrive. */
function pointer(target: Element | Window, type: string, at: { x: number; y: number }, init: MouseEventInit): void {
  act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: at.x, clientY: at.y, ...init })) })
}

export type Place = { x: number; y: number }

/** Presses on something, goes by these places, and lets go at the last unless it is told to hold. */
export function drag(target: Element, places: Place[], init: MouseEventInit & { hold?: boolean } = {}): () => void {
  const { hold, ...event } = init
  const last = places[places.length - 1]
  pointer(target, 'pointerdown', places[0], event)
  for (const at of places.slice(1)) pointer(window, 'pointermove', at, event)
  const letGo = () => {
    pointer(window, 'pointerup', last, event)
    // What a browser does after a press that began and ended on the board.
    fireEvent.click(target, { clientX: last.x, clientY: last.y, ...event })
  }
  if (!hold) letGo()
  return letGo
}

/** A press and a release in one place. */
export const press = (target: Element, init: MouseEventInit = {}) => drag(target, [{ x: init.clientX ?? 0, y: init.clientY ?? 0 }], init)

export const pane = () => document.querySelector('.lv-flow__pane')!
export const cardOf = (id: string) => document.querySelector<HTMLElement>(`.lv-flow__node[data-id="${id}"]`)!
export const lineOf = (id: string) => document.querySelector<SVGGElement>(`.lv-flow__edge[data-id="${id}"]`)!
export const selected = (held: Held) => [...held.nodes, ...held.edges].filter((one) => one.selected).map((one) => one.id)
