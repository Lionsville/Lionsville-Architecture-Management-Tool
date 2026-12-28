// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Components inside containers (ADR-0053): the third depth, on the rows a file already has. */
import { describe, expect, it } from 'vitest'
import { containerDiagramMembers, hoistedEnd, isComponentView, landedInterfaces, removeContainerDiagram, seedContainerDiagram } from './containerDiagram'
import { applicationOf, holdersOf, landingGesture, refinementRefusal } from './refines'
import type { HostModel } from './hostModel'
import type { DesignElement, Relation } from './types'

const el = (id: string, kind: DesignElement['kind'], parentId?: string): DesignElement =>
  ({ id, kind, name: id.toUpperCase(), lifecycle: 'live', ...(parentId ? { parentId } : {}) }) as DesignElement
const flow = (id: string, sourceId: string, targetId: string, more: Partial<Relation> = {}): Relation =>
  ({ id, type: 'flow', sourceId, targetId, ...more }) as Relation

// shop holds api and store; api holds router and pricing. crm holds sync.
const elements = [
  el('shop', 'application'), el('api', 'component', 'shop'), el('store', 'component', 'shop'),
  el('router', 'component', 'api'), el('pricing', 'component', 'api'),
  el('crm', 'application'), el('sync', 'component', 'crm'), el('buyer', 'actor'),
]
const relations = [
  flow('interface', 'crm', 'shop'),
  flow('landed', 'sync', 'router', { refines: 'interface' }),
  flow('keeps', 'pricing', 'store'),
  flow('asks', 'router', 'pricing'),
  flow('orders', 'buyer', 'api'),
]
const model = { name: 'x', elements, relations, diagrams: [] } as unknown as HostModel
const byId = (id: string) => elements.find((e) => e.id === id)
const onShop = { kind: 'container', applicationElementId: 'shop' } as const
const onApi = { kind: 'container', applicationElementId: 'api' } as const

describe('what holds a component', () => {
  it('is walked to the application, and a loop in a file ends the walk', () => {
    expect(holdersOf('router', byId)).toEqual(['router', 'api', 'shop'])
    expect(applicationOf('router', byId)).toBe('shop')
    const loop: Record<string, DesignElement> = { a: el('a', 'component', 'b'), b: el('b', 'component', 'a') }
    expect(holdersOf('a', (id) => loop[id])).toEqual(['a', 'b'])
  })
})

describe('one line at three depths', () => {
  it('is drawn at what stands beside the subject on each diagram', () => {
    // On the application's diagram a component's line is its container's.
    expect(hoistedEnd(byId, onShop, 'router')).toBe('api')
    expect(hoistedEnd(byId, onShop, 'sync')).toBe('crm')
    // Inside the container it is its own, and the container beside is a container.
    expect(hoistedEnd(byId, onApi, 'router')).toBe('router')
    expect(hoistedEnd(byId, onApi, 'store')).toBe('store')
    expect(hoistedEnd(byId, onApi, 'sync')).toBe('crm')
    expect(hoistedEnd(byId, onApi, 'api')).toBe('api')
    expect(hoistedEnd(byId, { kind: 'layer7' }, 'router')).toBe('router')
  })

  it('still lands the interface when its end sits deeper than a container', () => {
    const placed = new Set(['shop', 'api', 'store', 'crm'])
    expect([...landedInterfaces(relations, byId, onShop, placed)]).toEqual(['interface'])
    expect(refinementRefusal(relations[1], relations[0], byId)).toBeUndefined()
  })

  it('is moved into a component by an ordinary reconnect', () => {
    expect(landingGesture({ ...onApi }, flow('orders', 'buyer', 'api'), { sourceId: 'buyer', targetId: 'router' }, byId)).toEqual({ kind: 'reconnect' })
  })
})

describe('a container’s own diagram', () => {
  it('holds its components and what they talk to, the container beside it among them', () => {
    expect(containerDiagramMembers(model, 'api')).toEqual(['api', 'router', 'pricing', 'crm', 'store', 'buyer'])
    // The application's diagram is what it was.
    expect(containerDiagramMembers(model, 'shop')).toEqual(['shop', 'api', 'store', 'crm', 'buyer'])
    const seeded = seedContainerDiagram(model, 'api', { id: 'd', name: (name) => name })!
    expect(isComponentView(seeded, byId)).toBe(true)
    expect(isComponentView(onShop, byId)).toBe(false)
  })

  it('taken away gives its components’ lines back to the container', () => {
    const seeded = seedContainerDiagram(model, 'api', { id: 'd', name: (name) => name })!
    const command = removeContainerDiagram({ ...model, diagrams: [seeded] } as HostModel, 'd', () => 'new')
    expect(command).toMatchObject({ type: 'transaction', commands: [
      { type: 'relation.update', id: 'landed', patch: { targetId: 'api' } },
      { type: 'relation.update', id: 'keeps', patch: { sourceId: 'api' } },
      { type: 'element.delete', id: 'router' }, { type: 'element.delete', id: 'pricing' },
      { type: 'diagram.delete', id: 'd' },
    ] })
  })
})
