// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The dots behind the board. Written on their patterns as the board moves, never rendered. */
import { memo, useId, useLayoutEffect, useRef } from 'react'
import { dotLevels, dotOffset, dotRadius } from '../dots'
import type { FlowState } from '../store'
import { useHeld } from './context'

export const Background = memo(function Background({ gap = 20, size = 1, color }: {
  /** On the board, from one dot to the next. */
  gap?: number
  size?: number
  color?: string
}) {
  const { store } = useHeld()
  const id = useId().replace(/\W/gu, '')
  const svg = useRef<SVGSVGElement>(null)

  useLayoutEffect(() => {
    let held: FlowState['transform'] | undefined
    const put = ({ transform }: FlowState) => {
      if (!svg.current || transform === held) return
      held = transform
      const [x, y, zoom] = transform
      const { fine, strength, wide } = dotLevels(gap, zoom)
      const radius = dotRadius(size, zoom)
      const patterns = svg.current.querySelectorAll('pattern')
      ;[fine, wide].forEach((apart, i) => {
        const pattern = patterns[i]
        const dot = pattern?.firstElementChild
        if (!pattern || !dot) return
        // The dot is drawn in the middle of its tile, which is laid so that the dot falls on a round place of the board.
        pattern.setAttribute('x', String(dotOffset(x, apart) - apart / 2))
        pattern.setAttribute('y', String(dotOffset(y, apart) - apart / 2))
        for (const side of ['width', 'height']) pattern.setAttribute(side, String(apart))
        for (const middle of ['cx', 'cy']) dot.setAttribute(middle, String(apart / 2))
        dot.setAttribute('r', String(radius))
      })
      svg.current.querySelector('rect')?.setAttribute('opacity', String(strength))
    }
    put(store.getState())
    return store.subscribe(put)
  }, [store, gap, size])

  return (
    <svg ref={svg} className="lv-flow__background lv-flow__container" data-testid="rf__background" aria-hidden="true">
      {['fine', 'wide'].map((level) => (
        <pattern key={level} id={`${id}-${level}`} patternUnits="userSpaceOnUse">
          <circle className="lv-flow__background-pattern dots" style={{ fill: color }} />
        </pattern>
      ))}
      {['fine', 'wide'].map((level) => <rect key={level} width="100%" height="100%" fill={`url(#${id}-${level})`} />)}
    </svg>
  )
})
