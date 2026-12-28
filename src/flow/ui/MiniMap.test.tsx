// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import { card, drag, installPane, line, mount } from '../testing/canvas'
import type { Node } from '../types'
import { MiniMap } from './MiniMap'

beforeAll(installPane)
afterEach(cleanup)

const FAR = () => [card('a', 0, 0), card('b', 3900, 1940)]
const map = () => document.querySelector<HTMLElement>('.lv-flow__minimap-map')!
const read = (selector: string, ...names: string[]) => names.map((name) => Number(document.querySelector(selector)!.getAttribute(name)))
const frame = () => read('.lv-flow__minimap-frame', 'x', 'y', 'width', 'height')
const still = () => document.querySelector('.lv-flow__minimap-nodes')!.innerHTML

function open(extra: Partial<Parameters<typeof mount>[0]> = {}) {
  return mount({ nodes: FAR(), edges: [line('a', 'b', { data: { waypoints: [{ x: 2000, y: 0 }] } })], children: <MiniMap ariaLabel="Map" />, ...extra })
}

describe('the map of the board', () => {
  it('holds still while the frame goes over it with the window', () => {
    const { held } = open()
    const before = [still(), frame()] as const
    act(() => { void held.flow.setViewport({ x: -1000, y: -500, zoom: 1 }) })
    expect(still()).toBe(before[0])
    const [x, y, width, height] = frame()
    expect(x).toBeGreaterThan(before[1][0])
    expect(y).toBeGreaterThan(before[1][1])
    // The window is 1,000 by 600: the frame keeps its proportions.
    expect((width + 2) / (height + 2)).toBeCloseTo(1000 / 600)
  })

  it('writes the frame, and renders nothing for a pan', () => {
    const nodeColor = vi.fn(() => 'red')
    const { held } = open({ children: <MiniMap ariaLabel="Map" nodeColor={nodeColor} /> })
    nodeColor.mockClear()
    act(() => { void held.flow.setViewport({ x: -300, y: -500, zoom: 0.4 }) })
    expect(nodeColor).not.toHaveBeenCalled()
    act(() => held.setNodes([...FAR(), card('c', 9000, 0)]))
    expect(nodeColor).toHaveBeenCalled()
  })

  it('draws the cards, the lines by their bends, and under them the places the board has', () => {
    open({
      children: (
        <MiniMap<Node>
          ariaLabel="Map" extent={{ x: 0, y: 0, width: 8000, height: 4000 }} regions={[{ id: 'band', name: 'Back office', rect: { x: 0, y: 0, width: 8000, height: 400 }, fill: 'silver' }]}
          nodeColor={(node) => (node.id === 'a' ? 'red' : 'blue')}
        />
      ),
    })
    const [first, second] = document.querySelectorAll<SVGRectElement>('.lv-flow__minimap-node')
    expect([first.style.fill, second.style.fill]).toEqual(['red', 'blue'])
    expect(document.querySelector('.lv-flow__minimap-lines')!.getAttribute('d')!.match(/L/g)).toHaveLength(2)
    expect(document.querySelector('.lv-flow__minimap-region title')!.textContent).toBe('Back office')
    // The sheet is twice as wide as what stands on it, and the map is of the sheet.
    expect(Number(second.getAttribute('x'))).toBeLessThan(130)
    expect(document.querySelector<HTMLElement>('.lv-flow')!.style.getPropertyValue('--lv-flow-map-height')).toMatch(/^\d+px$/)
  })

  it('takes the window where it is pressed', async () => {
    const { held } = open()
    const [width, height] = read('.lv-flow__minimap-svg', 'width', 'height')
    await act(async () => {
      drag(map(), [{ x: width / 2, y: height / 2 }])
      await new Promise((done) => { setTimeout(done, 350) })
    })
    const middle = held.flow.screenToFlowPosition({ x: 500, y: 300 })
    expect(middle.x).toBeCloseTo(2000)
    expect(middle.y).toBeCloseTo(1000)
  })

  it('takes the board along with the frame, live', () => {
    const { held } = open()
    act(() => { void held.flow.setViewport({ x: -1000, y: -500, zoom: 1 }) })
    const [x, y, width, height] = frame()
    const at = { x: x + width / 2, y: y + height / 2 }
    const letGo = drag(map(), [at, { x: at.x + 20, y: at.y + 10 }], { hold: true })
    expect(frame()[0] - x).toBeCloseTo(20)
    expect(frame()[1] - y).toBeCloseTo(10)
    letGo()
  })

  it('brings the frame to a hand that takes hold beside it', () => {
    open()
    const letGo = drag(map(), [{ x: 200, y: 100 }, { x: 204, y: 100 }], { hold: true })
    const [x, , width] = frame()
    expect(x + width / 2).toBeCloseTo(204, 0)
    letGo()
  })

  it('zooms with the wheel about the middle of the window, and pans with the arrows', () => {
    const { held } = open()
    const middle = held.flow.screenToFlowPosition({ x: 500, y: 300 })
    fireEvent(map(), new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }))
    expect(held.flow.getZoom()).toBeCloseTo(1.1)
    expect(held.flow.screenToFlowPosition({ x: 500, y: 300 }).x).toBeCloseTo(middle.x)
    const { x, y } = held.flow.getViewport()
    expect(map().tabIndex).toBe(0)
    expect(fireEvent.keyDown(map(), { key: 'ArrowRight' })).toBe(false)
    fireEvent.keyDown(map(), { key: 'ArrowUp' })
    expect(held.flow.getViewport()).toMatchObject({ x: x - 100, y: y + 60 })
    expect(fireEvent.keyDown(map(), { key: 'Enter' })).toBe(true)
  })
})
