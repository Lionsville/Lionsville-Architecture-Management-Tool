// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** Something fixed to a corner or a side of the canvas, over the board. */
import type { HTMLAttributes, Ref } from 'react'
import { classes } from './classes'

export type PanelPosition = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'

export function Panel({ position = 'top-left', className, ...rest }: HTMLAttributes<HTMLDivElement> & {
  position?: PanelPosition
  ref?: Ref<HTMLDivElement>
}) {
  return <div className={classes('lv-flow__panel', ...position.split('-'), className)} {...rest} />
}
