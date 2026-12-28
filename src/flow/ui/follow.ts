// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * One press followed until it is let go, for every gesture alike.
 *
 * It listens on the window, so a drag that leaves the canvas goes on and one let go
 * outside it ends. Nothing is captured: what is under the pointer stays under it, which
 * is how a card shows that a line in hand would land on it.
 */
import type { FlowStore } from '../store'
import type { XYPosition } from '../types'
import { edgePan } from '../viewport'

/** On screen: a press that moved less than this is a click, whatever the hand did. */
export const DRAG_FROM = 3

export type Follow = {
  /** The pointer has moved far enough to mean it. */
  onStart?(event: PointerEvent): void
  onMove(event: PointerEvent): void
  onEnd(event: PointerEvent): void
  /** Let go without having moved. */
  onClick?(event: PointerEvent): void
  /** Broken off: by the system, by another gesture, or by the canvas going away. */
  onCancel?(): void
}

const noSelecting = (event: Event) => event.preventDefault()

export function follow(store: FlowStore, down: PointerEvent, { onStart, onMove, onEnd, onClick, onCancel }: Follow, from = DRAG_FROM): void {
  let started = false
  const mine = (event: PointerEvent) => event.pointerId === down.pointerId
  const move = (event: PointerEvent) => {
    if (!mine(event)) return
    // Let go where nobody heard it: over another window, or while a system dialog was up.
    if (event.pointerType === 'mouse' && event.buttons === 0) { up(event); return }
    if (!started) {
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < from) return
      started = true
      onStart?.(event)
    }
    onMove(event)
  }
  const done = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('selectstart', noSelecting)
  }
  const up = (event: PointerEvent) => {
    if (!mine(event)) return
    const was = started
    started = false
    if (was) store.swallowClick = true
    store.beginGesture(undefined)
    if (was) onEnd(event)
    else onClick?.(event)
  }
  const cancel = (event: PointerEvent) => { if (mine(event)) store.beginGesture(undefined) }

  store.beginGesture(() => {
    done()
    if (started) onCancel?.()
    started = false
  })
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('selectstart', noSelecting)
}

/** From the page to the pane's own pixels. */
export function inPane(store: FlowStore, event: { clientX: number; clientY: number }): XYPosition {
  const box = store.getState().domNode?.getBoundingClientRect()
  return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) }
}

/**
 * Moves the board along while a drag is held at the pane's edge, and says so after each
 * step, for the gesture to go on from where the pointer is now.
 */
export function edgePanning(store: FlowStore, where: () => XYPosition, onPanned: () => void): () => void {
  let frame = 0
  const step = () => {
    frame = requestAnimationFrame(step)
    const { transform, width, height } = store.getState()
    const by = edgePan(where(), { width, height })
    if (by.x === 0 && by.y === 0) return
    store.setTransform([transform[0] + by.x, transform[1] + by.y, transform[2]])
    onPanned()
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
