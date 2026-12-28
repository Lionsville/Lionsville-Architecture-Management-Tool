// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The canvas's store in React: who holds it, and the ways to read it. */
import { createContext, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { flowInstance } from '../instance'
import type { FlowInstance } from '../instance'
import { FlowStore } from '../store'
import type { FlowState } from '../store'
import type { Edge, InternalNode, Node, Viewport } from '../types'
import { viewportOf } from '../viewport'

type Held = { store: FlowStore; instance: FlowInstance }

export const FlowContext = createContext<Held | null>(null)
/** The card a handle or a resizer is on. */
export const NodeIdContext = createContext<string | null>(null)

/** Lets what stands beside a canvas — a toolbar, a shortcut — reach the one drawn inside it. */
export function FlowProvider({ children }: { children: ReactNode }) {
  const [held] = useState<Held>(() => {
    const store = new FlowStore()
    return { store, instance: flowInstance(store) }
  })
  return <FlowContext.Provider value={held}>{children}</FlowContext.Provider>
}

export function useHeld(): Held {
  const held = useContext(FlowContext)
  if (!held) throw new Error('This needs a canvas: put it inside a <FlowProvider>.')
  return held
}

/** The store itself, for a handler that reads it once or an effect that listens without rendering. */
export function useFlowStoreApi(): Pick<FlowStore, 'getState' | 'subscribe'> {
  return useHeld().store
}

/** One thing out of the store. Renders again when it is another thing, as `same` tells them apart. */
export function useFlowStore<T>(select: (state: FlowState) => T, same: (a: T, b: T) => boolean = Object.is): T {
  const { store } = useHeld()
  const held = useRef<{ value: T } | undefined>(undefined)
  const read = () => {
    const value = select(store.getState())
    if (!held.current || !same(held.current.value, value)) held.current = { value }
    return held.current.value
  }
  return useSyncExternalStore(store.subscribe, read, read)
}

/** What a component asks the canvas and tells it to do. The same object for as long as the canvas's provider is there. */
export function useFlow<N extends Node = Node, E extends Edge = Edge>(): FlowInstance<N, E> {
  return useHeld().instance as unknown as FlowInstance<N, E>
}

export function useNodes<N extends Node = Node>(): N[] {
  return useFlowStore((state) => state.nodes) as N[]
}

/** A card with the size it goes by. Renders again when that card changes, and no other. */
export function useInternalNode<N extends Node = Node>(id: string): InternalNode<N> | undefined {
  return useFlowStore((state) => state.nodeLookup.get(id)) as InternalNode<N> | undefined
}

/** Where the board stands. Renders again on every step of a pan: a card or a line wants something less than this. */
export function useViewport(): Viewport {
  const transform = useFlowStore((state) => state.transform)
  return useMemo(() => viewportOf(transform), [transform])
}
