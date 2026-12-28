// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The canvas under a real browser's layout and events (`npm run test:browser`): two
 * thousand cards, from the farthest zoom to the nearest.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import type { FlowInstance } from '../instance'
import type { Edge, Node } from '../types'
import { Background } from './Background'
import { Flow } from './Flow'
import { MiniMap } from './MiniMap'

let root: Root | undefined
let holder: HTMLElement | undefined
afterEach(() => { root?.unmount(); holder?.remove() })

const nodes: Node[] = Array.from({ length: 2000 }, (_, i) => ({
  id: `n${i}`, position: { x: (i % 50) * 260, y: Math.floor(i / 50) * 180 }, data: { label: `Card ${i}` }, width: 200, height: 120,
}))
const edges: Edge[] = Array.from({ length: 2400 }, (_, i) => ({ id: `e${i}`, source: `n${(i * 7) % 2000}`, target: `n${(i * 13 + 5) % 2000}` }))
const frames = (count: number) => new Promise<void>((done) => { const next = (left: number) => requestAnimationFrame(() => (left > 0 ? next(left - 1) : done())); next(count) })

async function open(): Promise<FlowInstance> {
  holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;inset:0;width:1400px;height:900px'
  document.body.append(holder)
  root = createRoot(holder)
  const flow = await new Promise<FlowInstance>((opened) => {
    root!.render(
      <Flow nodes={nodes} edges={edges} minZoom={0.02} maxZoom={4} onlyRenderVisibleElements onInit={opened}>
        <Background gap={26} />
        <MiniMap ariaLabel="Map" />
      </Flow>,
    )
  })
  await frames(2)
  return flow
}

const wheel = (init: WheelEventInit) => holder!.querySelector('.lv-flow__pane')!
  .dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 700, clientY: 450, ...init }))
const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]

describe('two thousand cards in a browser', () => {
  it('touches one element of the board for a pan', async () => {
    await open()
    const touched = new Set<string>()
    const watching = new MutationObserver((records) => {
      for (const { target } of records) touched.add((target as Element).getAttribute('class')?.split(' ')[0] ?? '?')
    })
    watching.observe(holder!.querySelector('.lv-flow__renderer')!, { subtree: true, attributes: true, childList: true })
    const took: number[] = []
    for (let i = 0; i < 10; i += 1) {
      const start = performance.now()
      wheel({ deltaX: 10, deltaY: 10 })
      took.push(performance.now() - start)
    }
    await frames(1)
    watching.disconnect()
    expect([...touched]).toEqual(['lv-flow__viewport'])
    // A frame is 16 ms, and the canvas is not what should fill it.
    expect(median(took)).toBeLessThan(4)
  })

  it('stands where it is told from two in a hundred to four times, with each card under its own place', async () => {
    const flow = await open()
    for (const zoom of [0.02, 0.05, 0.6, 1, 4]) {
      await flow.setCenter(5300, 3660, { zoom })
      await frames(2)
      // n1020 is the twenty-first card of the twenty-first row: its middle is at 5,300 by 3,660.
      const box = holder!.querySelector('[data-id="n1020"]')!.getBoundingClientRect()
      expect(Math.abs(box.x + box.width / 2 - 700)).toBeLessThan(0.5)
      expect(Math.abs(box.y + box.height / 2 - 450)).toBeLessThan(0.5)
      expect(box.width).toBeCloseTo(200 * zoom, 0)
    }
  })

  it('keeps the dots apart at every distance', async () => {
    const flow = await open()
    for (const zoom of [0.02, 0.05, 0.3, 1, 4]) {
      await flow.zoomTo(zoom)
      expect(Number(holder!.querySelector('.lv-flow__background pattern')!.getAttribute('width'))).toBeGreaterThanOrEqual(10)
    }
  })
})
