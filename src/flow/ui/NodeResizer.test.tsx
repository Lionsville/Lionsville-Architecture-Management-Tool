// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { card, drag, installPane, mount } from '../testing/canvas'
import { useFlow } from './context'
import { Flow } from './Flow'
import { NodeResizer } from './NodeResizer'

beforeAll(installPane)
afterEach(cleanup)

const control = (sides: string) => document.querySelector(`.lv-flow__resize-control.${sides}`)!

function open(props: Partial<Parameters<typeof mount>[0]> = {}) {
  const onResizeEnd = vi.fn()
  const { held } = mount({
    nodes: [card('a', 100, 100, { data: { drawn: () => <NodeResizer minWidth={60} minHeight={40} maxWidth={300} maxHeight={200} onResizeEnd={onResizeEnd} /> } })], ...props,
  })
  return { held, onResizeEnd }
}

describe('a card resized by hand', () => {
  it('grows by the corner in hand, at any zoom, and is said once it is let go', () => {
    const { held, onResizeEnd } = open({ defaultViewport: { x: 0, y: 0, zoom: 0.5 } })
    const letGo = drag(control('bottom.right.handle'), [{ x: 100, y: 80 }, { x: 110, y: 85 }], { hold: true })
    expect(held.nodes[0]).toMatchObject({ position: { x: 100, y: 100 }, width: 120, height: 70, resizing: true })
    expect(onResizeEnd).not.toHaveBeenCalled()
    letGo()
    expect(held.nodes[0].resizing).toBe(false)
    expect(onResizeEnd.mock.calls[0][1]).toEqual({ x: 100, y: 100, width: 120, height: 70 })
  })

  it('moves as well by its top or its left, and stops at its limits', () => {
    const { held } = open()
    drag(control('top.left.handle'), [{ x: 100, y: 100 }, { x: 180, y: -400 }])
    expect(held.nodes[0]).toMatchObject({ position: { x: 140, y: -40 }, width: 60, height: 200 })
  })

  it('goes to the grid while there is one', () => {
    const { held } = open({ snapToGrid: true, snapGrid: [20, 20] })
    drag(control('right.line'), [{ x: 200, y: 130 }, { x: 233, y: 130 }])
    expect(held.nodes[0].width).toBe(140)
  })

  it('goes back when the gesture is broken off', () => {
    const { held, onResizeEnd } = open()
    drag(control('left.line'), [{ x: 100, y: 130 }, { x: 60, y: 130 }], { hold: true })
    act(() => { window.dispatchEvent(new MouseEvent('pointercancel')) })
    expect(held.nodes[0]).toMatchObject({ position: { x: 100, y: 100 }, width: 100 })
    expect(onResizeEnd).not.toHaveBeenCalled()
  })
})

describe('a canvas nobody holds', () => {
  it('holds itself, and what reads one outside says so', () => {
    render(<Flow nodes={[card('a', 0, 0)]} edges={[]} />)
    expect(document.querySelector('.lv-flow__node')).not.toBeNull()
    const Outside = () => { useFlow(); return null }
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Outside />)).toThrow('FlowProvider')
    quiet.mockRestore()
  })
})
