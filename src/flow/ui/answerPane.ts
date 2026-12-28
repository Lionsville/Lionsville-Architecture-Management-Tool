// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * What the pane itself answers to: the wheel, a drag that moves the board, a drag with
 * Shift that selects, and two fingers.
 *
 * Listened for on the element and not through React, because what stands on the pane is
 * decided by the page: a card's menu is drawn elsewhere and is not on it, and the layers
 * a caller draws in the board are.
 */
import { contains, rectOf } from '../bounds'
import { selectionChanges } from '../changes'
import type { FlowStore } from '../store'
import type { Rect, XYPosition } from '../types'
import { clamp, toBoard, toPane, wheelPan, wheelZoom, zoomedAbout } from '../viewport'
import { chordHeld } from './chord'
import { edgePanning, follow, inPane } from './follow'

const on = (event: Event, selector: string): boolean => event.target instanceof Element && event.target.closest(selector) !== null
/** Something a person is typing in keeps its presses, Shift or not. */
const TYPED_IN = 'input, textarea, select, [contenteditable="true"]'

function zoomAt(store: FlowStore, at: XYPosition, factor: number): void {
  const { transform } = store.getState()
  const { minZoom, maxZoom } = store.handlers
  store.setTransform(zoomedAbout(transform, at, clamp(transform[2] * factor, minZoom, maxZoom)))
}

/** The wheel moves the board; with ⌘ or Ctrl it zooms about the pointer, and so does a pinch, which comes as Ctrl. */
function wheel(store: FlowStore, event: WheelEvent): void {
  if (on(event, '.nowheel')) return
  // Else the page scrolls under it, or a swipe goes back a page.
  event.preventDefault()
  if (chordHeld(event)) {
    zoomAt(store, inPane(store, event), wheelZoom(event))
    return
  }
  const [x, y, zoom] = store.getState().transform
  const by = wheelPan(event)
  store.setTransform([x + by.x, y + by.y, zoom])
}

function pan(store: FlowStore, pane: HTMLElement, down: PointerEvent): void {
  let last = { x: down.clientX, y: down.clientY }
  const still = () => pane.classList.remove('dragging')
  follow(store, down, {
    onStart: () => pane.classList.add('dragging'),
    onMove: (event) => {
      const [x, y, zoom] = store.getState().transform
      store.setTransform([x + event.clientX - last.x, y + event.clientY - last.y, zoom])
      last = { x: event.clientX, y: event.clientY }
    },
    onEnd: still,
    onCancel: still,
  })
}

/** What a rectangle on screen selects: every card wholly in it, and the lines of those cards. */
export function selectedIn(store: FlowStore, marquee: Rect): { nodes: Set<string>; edges: Set<string> } {
  const { nodeLookup, edges, transform } = store.getState()
  const at = toBoard(marquee, transform)
  const area = { ...at, width: marquee.width / transform[2], height: marquee.height / transform[2] }
  const nodes = new Set([...nodeLookup.values()].filter((node) => node.selectable !== false && contains(area, rectOf(node))).map((node) => node.id))
  const lines = edges.filter((edge) => edge.selectable !== false && (nodes.has(edge.source) || nodes.has(edge.target)))
  return { nodes, edges: new Set(lines.map((edge) => edge.id)) }
}

function marquee(store: FlowStore, down: PointerEvent): void {
  // Held on the board, so that the board moving along under it keeps the corner where it was put down.
  const corner = toBoard(inPane(store, down), store.getState().transform)
  let pointer = inPane(store, down)
  let stopPanning: (() => void) | undefined
  const update = () => {
    const from = toPane(corner, store.getState().transform)
    const rect = {
      x: Math.min(from.x, pointer.x), y: Math.min(from.y, pointer.y),
      width: Math.abs(pointer.x - from.x), height: Math.abs(pointer.y - from.y),
    }
    store.setState({ marquee: rect })
    const wanted = selectedIn(store, rect)
    store.tellNodes(selectionChanges(store.getState().nodes, wanted.nodes))
    store.tellEdges(selectionChanges(store.getState().edges, wanted.edges))
  }
  const finish = (box: boolean) => {
    stopPanning?.()
    store.setState({ marquee: null, selectionBox: box })
  }
  follow(store, down, {
    onStart: () => {
      store.clearSelection()
      stopPanning = edgePanning(store, () => pointer, update)
    },
    onMove: (event) => { pointer = inPane(store, event); update() },
    onEnd: () => finish(store.getState().nodes.some((node) => node.selected)),
    onCancel: () => finish(false),
  })
}

/** Two fingers: the board under them stays under them. */
function pinching(store: FlowStore): (event: PointerEvent) => void {
  const fingers = new Map<number, XYPosition>()
  const forget = (event: PointerEvent) => {
    fingers.delete(event.pointerId)
    if (fingers.size > 0) return
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', forget)
    window.removeEventListener('pointercancel', forget)
  }
  const spread = () => {
    const [a, b] = [...fingers.values()]
    return { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.hypot(a.x - b.x, a.y - b.y) }
  }
  const move = (event: PointerEvent) => {
    if (!fingers.has(event.pointerId)) return
    if (fingers.size !== 2) { fingers.set(event.pointerId, inPane(store, event)); return }
    const before = spread()
    fingers.set(event.pointerId, inPane(store, event))
    const after = spread()
    const [x, y, zoom] = store.getState().transform
    store.setTransform([x + after.middle.x - before.middle.x, y + after.middle.y - before.middle.y, zoom])
    if (before.apart > 0) zoomAt(store, after.middle, after.apart / before.apart)
  }
  return (event) => {
    if (event.pointerType !== 'touch') return
    if (fingers.size === 0) {
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', forget)
      window.addEventListener('pointercancel', forget)
    }
    fingers.set(event.pointerId, inPane(store, event))
    // The first finger had begun to move the board, or a card: neither, now.
    if (fingers.size === 2) store.beginGesture(undefined)
  }
}

/** Listens on the pane, until the answer is called. */
export function answerPane(store: FlowStore, pane: HTMLElement): () => void {
  const finger = pinching(store)
  let pinched = false

  const early = (event: PointerEvent) => {
    store.swallowClick = false
    pinched = event.pointerType === 'touch' && event.isPrimary === false
    finger(event)
    // A second finger is half of a pinch, wherever it comes down.
    if (pinched) { event.stopPropagation(); return }
    if (event.button !== 0 || !event.shiftKey || on(event, TYPED_IN)) return
    marquee(store, event)
    // A card pressed with Shift is added by its click, and dragged from it is a selection too.
    if (event.target !== pane) { event.stopPropagation(); event.preventDefault() }
  }
  const press = (event: PointerEvent) => {
    if (pinched) return
    // The middle button moves the board from anywhere on it, a card included.
    const moves = event.button === 1 || (event.button === 0 && !event.ctrlKey && !event.shiftKey && !on(event, '.nopan'))
    if (!moves) return
    // Whatever was moving the board stops under the hand.
    store.setTransform(store.getState().transform)
    pan(store, pane, event)
  }
  const click = (event: MouseEvent) => {
    if (!store.swallowClick) return
    store.swallowClick = false
    event.stopPropagation()
  }
  const turn = (event: WheelEvent) => wheel(store, event)

  pane.addEventListener('pointerdown', early, true)
  pane.addEventListener('pointerdown', press)
  pane.addEventListener('click', click, true)
  pane.addEventListener('wheel', turn, { passive: false })
  return () => {
    pane.removeEventListener('pointerdown', early, true)
    pane.removeEventListener('pointerdown', press)
    pane.removeEventListener('click', click, true)
    pane.removeEventListener('wheel', turn)
  }
}
