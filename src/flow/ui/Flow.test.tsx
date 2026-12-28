// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import { card, cardOf, drag, installPane, line, lineOf, mount, pane, press, selected } from '../testing/canvas'
import type { Edge, NodeChange } from '../types'
import { useFlowStore, useInternalNode, useNodes, useViewport } from './context'
import { BaseEdge, EdgeLabelRenderer, ViewportPortal } from './EdgesLayer'
import { Handle } from './Handle'
import { Background } from './Background'

beforeAll(installPane)
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const THREE = () => [card('a', 0, 0), card('b', 300, 0), card('c', 300, 300)]
const board = () => document.querySelector<HTMLElement>('.lv-flow__viewport')!.style.transform
const wheel = (init: WheelEventInit) => fireEvent(pane(), new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }))

describe('the window over the board', () => {
  it('goes with the wheel, and takes the wheel from the page', () => {
    mount({ nodes: THREE() })
    expect(wheel({ deltaX: 20, deltaY: 60 })).toBe(false)
    expect(board()).toBe('translate(-10px, -30px) scale(1)')
  })

  it('zooms about the pointer with Ctrl or ⌘, and stops at the range', () => {
    const { held } = mount({ nodes: THREE() })
    for (const key of ['ctrlKey', 'metaKey']) {
      const under = held.flow.screenToFlowPosition({ x: 400, y: 200 })
      wheel({ deltaY: -10, clientX: 400, clientY: 200, [key]: true })
      expect(held.flow.screenToFlowPosition({ x: 400, y: 200 }).x).toBeCloseTo(under.x)
      expect(held.flow.screenToFlowPosition({ x: 400, y: 200 }).y).toBeCloseTo(under.y)
    }
    expect(held.flow.getZoom()).toBeCloseTo(Math.exp(0.2))
    for (let i = 0; i < 80; i += 1) wheel({ deltaY: 120, ctrlKey: true })
    expect(held.flow.getZoom()).toBe(0.02)
    for (let i = 0; i < 80; i += 1) wheel({ deltaY: -120, ctrlKey: true })
    expect(held.flow.getZoom()).toBe(4)
  })

  it('goes with a drag on the open board, which is not a press on it', () => {
    const onPaneClick = vi.fn()
    mount({ nodes: THREE(), onPaneClick })
    drag(pane(), [{ x: 500, y: 300 }, { x: 540, y: 310 }, { x: 560, y: 350 }])
    expect(board()).toBe('translate(60px, 50px) scale(1)')
    expect(onPaneClick).not.toHaveBeenCalled()
    press(pane())
    expect(onPaneClick).toHaveBeenCalledTimes(1)
  })

  it('goes with the middle button from anywhere, and with a card nobody may move', () => {
    mount({ nodes: THREE(), nodesDraggable: false })
    drag(cardOf('a'), [{ x: 10, y: 10 }, { x: 30, y: 10 }])
    expect(board()).toBe('translate(20px, 0px) scale(1)')
    drag(cardOf('a'), [{ x: 10, y: 10 }, { x: 10, y: 50 }], { button: 1 })
    expect(board()).toBe('translate(20px, 40px) scale(1)')
  })

  it('renders no card and no line as it goes', () => {
    const drawn = vi.fn()
    const Line = ({ sourceX }: { sourceX: number }) => { drawn(); return <path d={`M${sourceX} 0`} /> }
    const { held } = mount({ nodes: THREE(), edges: [line('a', 'b', { type: 'counted' })], edgeTypes: { counted: Line } })
    const before = [new Map(held.draws), drawn.mock.calls.length]
    wheel({ deltaY: 60 })
    wheel({ deltaY: -30, ctrlKey: true })
    drag(pane(), [{ x: 500, y: 300 }, { x: 540, y: 310 }])
    expect([held.draws, drawn.mock.calls.length]).toEqual(before)
  })

  it('leaves the wheel to what scrolls on the board', () => {
    mount({ nodes: [card('a', 0, 0, { data: { drawn: () => <div className="nowheel" data-testid="list" /> } })] })
    expect(fireEvent(document.querySelector('[data-testid="list"]')!, new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 60 }))).toBe(true)
    expect(board()).toBe('translate(0px, 0px) scale(1)')
  })

  it('goes with two fingers, and grows as they part', () => {
    const { held } = mount({ nodes: THREE() })
    const finger = (target: Element | Window, type: string, pointerId: number, x: number) => act(() => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 300 })
      target.dispatchEvent(Object.assign(event, { pointerId, pointerType: 'touch', isPrimary: pointerId === 1 }))
    })
    finger(pane(), 'pointerdown', 1, 400)
    finger(pane(), 'pointerdown', 2, 600)
    const middle = held.flow.screenToFlowPosition({ x: 500, y: 300 })
    finger(window, 'pointermove', 1, 300)
    finger(window, 'pointermove', 2, 700)
    expect(held.flow.getZoom()).toBeCloseTo(2)
    expect(held.flow.screenToFlowPosition({ x: 500, y: 300 }).x).toBeCloseTo(middle.x)
    finger(window, 'pointerup', 1, 300)
    finger(window, 'pointerup', 2, 700)
    finger(window, 'pointermove', 2, 900)
    expect(held.flow.getZoom()).toBeCloseTo(2)
  })

  it('opens where it is told, says where it is, and undoes a scroll the browser made for the focus', () => {
    const onViewportChange = vi.fn()
    mount({ nodes: THREE(), defaultViewport: { x: 5, y: 6, zoom: 0.5 }, onViewportChange })
    expect(board()).toBe('translate(5px, 6px) scale(0.5)')
    expect(onViewportChange).not.toHaveBeenCalled()
    wheel({ deltaY: 20 })
    expect(onViewportChange).toHaveBeenLastCalledWith({ x: 5, y: -4, zoom: 0.5 })
    const root = document.querySelector<HTMLElement>('.lv-flow')!
    root.scrollTo = vi.fn() as unknown as typeof root.scrollTo
    fireEvent.scroll(root)
    expect(root.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
  })
})

describe('told where to go', () => {
  it('frames every card, or the ones named, and answers for the whole of the page', async () => {
    const { held } = mount({ nodes: THREE() })
    await act(async () => { await held.flow.fitView({ padding: 0 }) })
    expect(held.flow.getZoom()).toBeCloseTo(600 / 360)
    await act(async () => { await held.flow.fitView({ nodes: [{ id: 'c' }], maxZoom: 1 }) })
    expect(held.flow.flowToScreenPosition({ x: 350, y: 330 })).toEqual({ x: 500, y: 300 })
    await act(async () => { await held.flow.zoomTo(9) })
    expect(held.flow.getZoom()).toBe(4)
    await act(async () => { await held.flow.setCenter(0, 0, { zoom: 1 }) })
    expect(held.flow.getViewport()).toEqual({ x: 500, y: 300, zoom: 1 })
    await act(async () => { await held.flow.fitBounds({ x: 0, y: 0, width: 1000, height: 100 }, { padding: 0 }) })
    expect(held.flow.getViewport()).toEqual({ x: 0, y: 250, zoom: 1 })
  })

  it('goes there over a moment, and stops under a hand', async () => {
    const { held } = mount({ nodes: THREE() })
    let arrived: boolean | undefined
    await act(async () => { arrived = await held.flow.setViewport({ x: 100, y: 0, zoom: 1 }, { duration: 40 }) })
    expect([arrived, held.flow.getViewport().x]).toEqual([true, 100])
    await act(async () => {
      const going = held.flow.setViewport({ x: 900, y: 0, zoom: 1 }, { duration: 5000 })
      wheel({ deltaY: 2 })
      arrived = await going
    })
    expect(arrived).toBe(false)
    expect(held.flow.getViewport().x).toBeLessThan(200)
  })

  it('goes there at once for a person who asked for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { held } = mount({ nodes: THREE() })
    act(() => { void held.flow.setViewport({ x: 100, y: 0, zoom: 1 }, { duration: 5000 }) })
    expect(held.flow.getViewport().x).toBe(100)
    vi.unstubAllGlobals()
  })

  it('frames a card that is not there yet once it is', async () => {
    const { held } = mount({ nodes: [card('a', 0, 0)] })
    let framed: Promise<boolean> | undefined
    act(() => { framed = held.flow.fitView({ nodes: [{ id: 'late' }], maxZoom: 1 }) })
    expect(held.flow.getViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    act(() => held.setNodes([card('a', 0, 0), card('late', 1000, 1000)]))
    await act(async () => { expect(await framed).toBe(true) })
    expect(held.flow.flowToScreenPosition({ x: 1050, y: 1030 })).toEqual({ x: 500, y: 300 })
  })
})

describe('a card', () => {
  it('is picked by a press, alone, and with Shift beside the others or out of them', () => {
    const { held } = mount({ nodes: THREE(), edges: [line('a', 'b')] })
    press(cardOf('a'))
    expect(selected(held)).toEqual(['a'])
    press(cardOf('b'), { shiftKey: true })
    expect(selected(held)).toEqual(['a', 'b'])
    press(cardOf('a'), { shiftKey: true })
    expect(selected(held)).toEqual(['b'])
    press(lineOf('a-b'))
    expect(selected(held)).toEqual(['a-b'])
    press(pane())
    expect(selected(held)).toEqual([])
  })

  it('goes with the pointer in the board\'s own units, and says when it starts and stops', () => {
    const [onNodeDragStart, onNodeDragStop] = [vi.fn(), vi.fn()]
    const { held } = mount({ nodes: THREE(), defaultViewport: { x: 0, y: 0, zoom: 0.5 }, onNodeDragStart, onNodeDragStop })
    const letGo = drag(cardOf('a'), [{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 140, y: 120 }], { hold: true })
    expect(cardOf('a').className).toContain('dragging')
    expect(held.nodes[0]).toMatchObject({ position: { x: 80, y: 40 }, dragging: true, selected: true })
    expect(onNodeDragStart.mock.calls[0][1].id).toBe('a')
    letGo()
    expect(held.nodes[0]).toMatchObject({ position: { x: 80, y: 40 }, dragging: false })
    expect(onNodeDragStop.mock.calls[0][1]).toMatchObject({ id: 'a', position: { x: 80, y: 40 } })
    expect(cardOf('a').className).not.toContain('dragging')
  })

  it('does not move for a hand that only shook', () => {
    const onNodeDragStop = vi.fn()
    const { held } = mount({ nodes: THREE(), onNodeDragStop })
    drag(cardOf('a'), [{ x: 100, y: 100 }, { x: 101, y: 101 }])
    expect(onNodeDragStop).not.toHaveBeenCalled()
    expect(held.nodes[0].position).toEqual({ x: 0, y: 0 })
    expect(selected(held)).toEqual(['a'])
  })

  it('takes the others picked with it, each as far, and to the grid by the one in hand', () => {
    const { held } = mount({ nodes: [card('a', 3, 0, { selected: true }), card('b', 300, 7, { selected: true }), card('c', 0, 400)], snapToGrid: true, snapGrid: [20, 20] })
    drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 31, y: 12 }])
    expect(held.nodes.map((node) => node.position)).toEqual([{ x: 40, y: 20 }, { x: 337, y: 27 }, { x: 0, y: 400 }])
    expect(selected(held)).toEqual(['a', 'b'])
  })

  it('stays where whoever is told puts it, and is let go there', () => {
    const onNodeDragStop = vi.fn()
    const guide = (changes: NodeChange[]) => { for (const change of changes) if (change.type === 'position' && change.dragging && change.position) change.position.x = 50 }
    const { held } = mount({ nodes: THREE(), onNodesChange: guide, onNodeDragStop })
    drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 47, y: 30 }])
    expect(held.nodes[0].position).toEqual({ x: 50, y: 30 })
    expect(onNodeDragStop.mock.calls[0][1].position).toEqual({ x: 50, y: 30 })
  })

  it('draws nothing but itself and its lines while it goes, and its content not at all', () => {
    const drawn: string[] = []
    const Line = ({ id }: { id: string }) => { drawn.push(id); return null }
    const { held } = mount({ nodes: THREE().map((node) => ({ ...node, selected: node.id === 'a' })), edges: [line('a', 'b', { type: 'l' }), line('b', 'c', { type: 'l' })], edgeTypes: { l: Line } })
    const letGo = drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 10, y: 0 }], { hold: true })
    const before = new Map(held.draws)
    drawn.length = 0
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 0 })) })
    expect(new Set(drawn)).toEqual(new Set(['a-b']))
    expect(held.draws).toEqual(before)
    letGo()
  })

  it('goes back where it was when the gesture is broken off', () => {
    const onNodeDragStop = vi.fn()
    const { held } = mount({ nodes: THREE(), onNodeDragStop })
    drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 90, y: 0 }], { hold: true })
    act(() => { window.dispatchEvent(new MouseEvent('pointercancel')) })
    expect(held.nodes[0]).toMatchObject({ position: { x: 0, y: 0 }, dragging: false })
    expect(onNodeDragStop).not.toHaveBeenCalled()
  })

  it('takes the board along when it is held at the edge', async () => {
    const { held } = mount({ nodes: THREE() })
    const letGo = drag(cardOf('a'), [{ x: 50, y: 300 }, { x: 990, y: 300 }], { hold: true })
    await act(async () => { await new Promise((done) => { setTimeout(done, 80) }) })
    expect(held.flow.getViewport().x).toBeLessThan(0)
    expect(held.nodes[0].position.x).toBeGreaterThan(940)
    letGo()
  })

  it('leaves a press to a control on it', () => {
    const { held } = mount({ nodes: [card('a', 0, 0, { data: { drawn: () => <button className="nodrag" type="button">x</button> } })] })
    drag(document.querySelector('.lv-flow__node button')!, [{ x: 0, y: 0 }, { x: 90, y: 0 }])
    expect(held.nodes[0].position).toEqual({ x: 0, y: 0 })
  })

  it('takes the focus and says what it answers to, and passes on what is done to it', () => {
    const told = { onNodeMouseEnter: vi.fn(), onNodeMouseLeave: vi.fn(), onNodeDoubleClick: vi.fn(), onNodeContextMenu: vi.fn(), onNodeClick: vi.fn() }
    mount({ nodes: THREE(), ariaLabelConfig: { 'node.a11yDescription.default': 'Enter selects it.' }, ...told })
    expect(cardOf('a').tabIndex).toBe(0)
    expect(document.getElementById(cardOf('a').getAttribute('aria-describedby')!)?.textContent).toBe('Enter selects it.')
    fireEvent.mouseEnter(cardOf('a'))
    fireEvent.mouseLeave(cardOf('a'))
    fireEvent.click(cardOf('a'))
    fireEvent.doubleClick(cardOf('a'))
    fireEvent.contextMenu(cardOf('a'))
    for (const said of Object.values(told)) expect(said.mock.calls[0][1]).toMatchObject({ id: 'a' })
  })
})

describe('a drag with Shift', () => {
  it('picks the cards wholly in it and their lines, and puts a box round them that moves them', () => {
    const onSelectionContextMenu = vi.fn()
    const { held } = mount({ nodes: THREE(), edges: [line('a', 'b'), line('b', 'c')], onSelectionContextMenu })
    const letGo = drag(pane(), [{ x: 450, y: 450 }, { x: 350, y: 200 }, { x: 290, y: 30 }], { shiftKey: true, hold: true })
    expect(document.querySelector<HTMLElement>('.lv-flow__selection')!.style.width).toBe('160px')
    // Half of b is in it, which is not b.
    expect(selected(held)).toEqual(['c', 'b-c'])
    letGo()
    expect(document.querySelector('.lv-flow__selection')).toBeNull()
    const box = document.querySelector<HTMLElement>('.lv-flow__nodesselection-rect')!
    expect(box.style.transform).toBe('translate(300px, 300px)')
    fireEvent.contextMenu(box)
    expect(onSelectionContextMenu.mock.calls[0][1].map((node: { id: string }) => node.id)).toEqual(['c'])
    drag(box, [{ x: 310, y: 310 }, { x: 330, y: 310 }])
    expect(held.nodes[2].position).toEqual({ x: 320, y: 300 })
    press(pane())
    expect(selected(held)).toEqual([])
    expect(document.querySelector('.lv-flow__nodesselection-rect')).toBeNull()
  })

  it('may begin on a card, which stays where it is', () => {
    const { held } = mount({ nodes: THREE() })
    drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 450, y: 100 }], { shiftKey: true })
    expect(held.nodes[0].position).toEqual({ x: 0, y: 0 })
    expect(selected(held)).toEqual(['a', 'b'])
  })
})

describe('a line', () => {
  const ended = (id: string) => card(id, id === 'a' ? 0 : 300, 0, {
    data: { drawn: () => (<><Handle type="target" position="left" id="left-t" /><Handle type="source" position="right" id="right-s" /></>) },
  })
  const handle = (id: string, which: string) => cardOf(id).querySelector(`[data-handleid="${which}"]`)!

  it('is drawn from a handle to the one nearest where it is let go', () => {
    const told = { onConnectStart: vi.fn(), onConnect: vi.fn(), onConnectEnd: vi.fn() }
    mount({ nodes: [ended('a'), ended('b')], connectionRadius: 60, ...told })
    const letGo = drag(handle('a', 'right-s'), [{ x: 100, y: 30 }, { x: 200, y: 90 }, { x: 260, y: 50 }], { hold: true })
    expect(document.querySelector('.lv-flow')!.getAttribute('data-connecting')).toBe('true')
    expect(document.querySelector('.lv-flow__connection-path')!.getAttribute('d')).toMatch(/300,30$/)
    expect(handle('b', 'left-t').classList.contains('connectingto')).toBe(true)
    letGo()
    expect(told.onConnectStart.mock.calls[0][1]).toEqual({ nodeId: 'a', handleId: 'right-s', handleType: 'source' })
    expect(told.onConnect).toHaveBeenCalledWith({ source: 'a', sourceHandle: 'right-s', target: 'b', targetHandle: 'left-t' })
    expect(told.onConnectEnd.mock.calls[0][1]).toMatchObject({ isValid: true, toNode: { id: 'b' } })
    expect(document.querySelector('.lv-flow__connection')).toBeNull()
    expect(document.querySelector('.lv-flow')!.hasAttribute('data-connecting')).toBe(false)
    expect(handle('b', 'left-t').classList.contains('connectingto')).toBe(false)
  })

  it('lands nowhere on open board, and is told so', () => {
    const told = { onConnect: vi.fn(), onConnectEnd: vi.fn() }
    mount({ nodes: [ended('a'), ended('b')], ...told })
    drag(handle('a', 'right-s'), [{ x: 100, y: 30 }, { x: 200, y: 400 }])
    expect(told.onConnect).not.toHaveBeenCalled()
    expect(told.onConnectEnd.mock.calls[0][1]).toMatchObject({ isValid: null, toHandle: null, toNode: null, fromNode: { id: 'a' } })
  })

  it('is drawn from no handle that takes none', () => {
    const onConnectStart = vi.fn()
    mount({ nodes: [card('a', 0, 0, { data: { drawn: () => <Handle id="shut" isConnectable={false} /> } })], onConnectStart })
    drag(handle('a', 'shut'), [{ x: 0, y: 0 }, { x: 90, y: 0 }])
    expect(onConnectStart).not.toHaveBeenCalled()
  })

  it('has its ends taken where it is drawn to, and carried to another card', () => {
    const told = { onReconnectStart: vi.fn(), onReconnect: vi.fn(), onReconnectEnd: vi.fn(), onConnect: vi.fn() }
    const Line = () => <BaseEdge path="M100 10L300 50" />
    mount({ nodes: [ended('a'), ended('b'), { ...ended('c'), position: { x: 300, y: 300 } }], edges: [line('a', 'b', { type: 'l' })], edgeTypes: { l: Line }, connectionRadius: 60, ...told })
    const grip = lineOf('a-b').querySelector('.lv-flow__edgeupdater-target')!
    const [cx, cy] = ['cx', 'cy'].map((name) => Number(grip.getAttribute(name)))
    // Off the card, back along the line.
    expect(Math.hypot(cx - 300, cy - 50)).toBeCloseTo(10)
    expect(cx).toBeLessThan(300)
    const letGo = drag(grip, [{ x: cx, y: cy }, { x: 290, y: 200 }, { x: 290, y: 320 }], { hold: true })
    expect(lineOf('a-b').querySelector('.lv-flow__edge-path')).toBeNull()
    letGo()
    expect(told.onReconnectStart.mock.calls[0].slice(1)).toEqual([expect.objectContaining({ id: 'a-b' }), 'source'])
    expect(told.onReconnect).toHaveBeenCalledWith(expect.objectContaining({ id: 'a-b' }), { source: 'a', sourceHandle: null, target: 'c', targetHandle: 'left-t' })
    expect(told.onReconnectEnd.mock.calls[0][3]).toMatchObject({ isValid: true })
    expect(told.onConnect).not.toHaveBeenCalled()
    expect(lineOf('a-b').querySelector('.lv-flow__edge-path')).not.toBeNull()
  })

  it('offers the ends it says, and none where nobody hears of it', () => {
    const edges: Edge[] = [line('a', 'b', { reconnectable: 'source' }), line('b', 'a', { reconnectable: false })]
    const { unmount } = mount({ nodes: [ended('a'), ended('b')], edges, onReconnect: vi.fn() })
    const grips = () => [...document.querySelectorAll('.lv-flow__edgeupdater')].map((one) => one.getAttribute('class'))
    expect(grips()).toEqual([expect.stringContaining('edgeupdater-source')])
    unmount()
    mount({ nodes: [ended('a'), ended('b')], edges })
    expect(grips()).toEqual([])
  })

  it('is drawn between two cards from the size they declare, by the handles it names or the sides they turn to each other', () => {
    const seen: unknown[] = []
    const Line = ({ sourceX, sourceY, sourcePosition, targetX, targetPosition }: Record<string, unknown>) => { seen.push([sourceX, sourceY, sourcePosition, targetX, targetPosition]); return null }
    mount({ nodes: [ended('a'), ended('b')], edges: [line('a', 'b', { type: 'l' })], edgeTypes: { l: Line } })
    expect(seen[0]).toEqual([100, 30, 'right', 300, 'left'])
  })

  it('goes over another by its place, wears its head, and is not there without both its cards', () => {
    mount({
      nodes: [card('a', 0, 0), card('b', 300, 0)],
      edges: [line('a', 'b', { zIndex: 2, ariaLabel: 'From a to b', markerEnd: { type: 'arrowclosed', color: 'red' } }), line('b', 'a', { focusable: true, selectable: false }), line('a', 'gone')],
      ariaLabelConfig: { 'edge.a11yDescription.default': 'Enter selects it.' },
    })
    const [under, over, ...rest] = document.querySelectorAll<SVGGElement>('.lv-flow__edge')
    expect([under.dataset.id, over.dataset.id, rest.length]).toEqual(['b-a', 'a-b', 0])
    expect(over.getAttribute('role')).toBe('img')
    expect(under.getAttribute('tabindex')).toBe('0')
    expect(document.getElementById(under.getAttribute('aria-describedby')!)?.textContent).toBe('Enter selects it.')
    const url = over.querySelector('.lv-flow__edge-path')!.getAttribute('marker-end')!
    expect(document.getElementById(url.slice(6, -2))?.tagName.toLowerCase()).toBe('marker')
    press(under)
    expect(under.getAttribute('class')).not.toContain('selected')
  })

  it('passes on what is done to it', () => {
    const told = { onEdgeClick: vi.fn(), onEdgeDoubleClick: vi.fn(), onEdgeContextMenu: vi.fn() }
    mount({ nodes: THREE(), edges: [line('a', 'b')], ...told })
    fireEvent.click(lineOf('a-b'))
    fireEvent.doubleClick(lineOf('a-b'))
    fireEvent.contextMenu(lineOf('a-b'))
    for (const said of Object.values(told)) expect(said.mock.calls[0][1]).toMatchObject({ id: 'a-b' })
  })
})

describe('a board of two thousand cards', () => {
  const many = () => Array.from({ length: 2000 }, (_, i) => card(`n${i}`, (i % 50) * 200, Math.floor(i / 50) * 120))
  const drawn = () => document.querySelectorAll('.lv-flow__node').length

  it('draws what is near the window, and asks again only at the edge of that', () => {
    const { held } = mount({ nodes: many(), edges: [line('n0', 'n1999'), line('n1998', 'n1999')], onlyRenderVisibleElements: true })
    const first = drawn()
    expect(first).toBeGreaterThan(30)
    expect(first).toBeLessThan(150)
    // A line across the window is drawn though neither of its cards is in it.
    expect(lineOf('n1998-n1999')).toBeNull()
    expect(lineOf('n0-n1999')).not.toBeNull()
    const draws = held.draws.size
    wheel({ deltaY: 200 })
    expect(held.draws.size).toBe(draws)
    wheel({ deltaX: 15_000, deltaY: 6000 })
    expect(cardOf('n0')).toBeNull()
    expect(cardOf('n1999')).toBeNull()
    expect(drawn()).toBeLessThan(150)
  })

  it('draws every one from as far off as a board goes', () => {
    mount({ nodes: many(), onlyRenderVisibleElements: true, defaultViewport: { x: 0, y: 0, zoom: 0.05 } })
    expect(drawn()).toBe(2000)
  })
})

describe('a card measured at another size than it declared', () => {
  it('goes by what is there, until it declares another', () => {
    let answer: ((entries: { target: Element }[]) => void) | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: { target: Element }[]) => void) { this.callback = callback }
      callback: (entries: { target: Element }[]) => void
      observe(target: Element) { if (target.classList.contains('lv-flow__node')) answer = this.callback }
      unobserve() { /* nothing is held */ }
      disconnect() { /* nothing is held */ }
    })
    const { held } = mount({ nodes: THREE() })
    const element = cardOf('a')
    const seen = (width: number) => act(() => {
      Object.defineProperty(element, 'offsetWidth', { configurable: true, value: width })
      answer!([{ target: element }])
    })
    seen(100)
    expect(held.flow.getInternalNode('a')?.measured.width).toBe(100)
    seen(140)
    expect(held.flow.getInternalNode('a')?.measured).toEqual({ width: 140, height: 60 })
    act(() => held.setNodes(held.nodes.map((node) => (node.id === 'a' ? { ...node, position: { x: 9, y: 9 } } : node))))
    expect(held.flow.getInternalNode('a')?.measured.width).toBe(140)
    act(() => held.setNodes(held.nodes.map((node) => (node.id === 'a' ? { ...node, width: 200 } : node))))
    expect(held.flow.getInternalNode('a')?.measured.width).toBe(200)
    expect(held.flow.getNodesBounds(['a'])).toEqual({ x: 9, y: 9, width: 200, height: 60 })
    vi.unstubAllGlobals()
  })
})

describe('what stands on the canvas', () => {
  it('is drawn in the board, over the lines, or behind it all, and reads the canvas', () => {
    function Reader() {
      const { zoom } = useViewport()
      const names = useNodes().map((node) => node.id).join()
      const width = useInternalNode('a')?.measured.width
      const wide = useFlowStore((state) => state.width)
      return <output>{[zoom, names, width, wide].join(' ')}</output>
    }
    mount({
      nodes: THREE(),
      children: <><Background gap={26} color="red" /><ViewportPortal><i data-testid="band" /></ViewportPortal><EdgeLabelRenderer><b data-testid="words" /></EdgeLabelRenderer><Reader /></>,
    })
    expect(document.querySelector('.lv-flow__viewport-portal [data-testid="band"]')).not.toBeNull()
    expect(document.querySelector('.lv-flow__edgelabel-renderer [data-testid="words"]')).not.toBeNull()
    expect(document.querySelector('output')!.textContent).toBe('1 a,b,c 100 1000')
    const fine = document.querySelector('pattern')!
    expect(fine.getAttribute('width')).toBe('26')
    wheel({ deltaY: 120, ctrlKey: true })
    expect(Number(fine.getAttribute('width'))).toBeCloseTo(26 / 1.1)
    expect(document.querySelector('output')!.textContent).toContain('0.909')
  })

  it('says what is picked as it opens, and then only when it is another thing', () => {
    const onSelectionChange = vi.fn()
    mount({ nodes: [card('a', 0, 0, { selected: true }), card('b', 300, 0)], onSelectionChange })
    const said = () => onSelectionChange.mock.calls.map(([{ nodes }]) => nodes.map((node: { id: string }) => node.id).join())
    expect(said()).toEqual(['a'])
    drag(cardOf('a'), [{ x: 0, y: 0 }, { x: 40, y: 0 }])
    expect(said()).toEqual(['a'])
    press(cardOf('b'))
    expect(said()).toEqual(['a', 'b'])
  })
})
