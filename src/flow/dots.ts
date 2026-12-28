// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** The dots behind a board, at any zoom. */

/** On screen: closer than this, dots are a grey wash rather than a grid. */
export const CLOSEST = 10

/**
 * Two grids of dots, one on every other place of the other: the wide one is always
 * drawn whole, and the fine one between its dots goes as they come to stand
 * {@link CLOSEST} apart, where the wide one takes its place. So a board zoomed out
 * loses half its dots at a time, each half fading, and never all of them turn to grey.
 * Sizes are on screen.
 */
export function dotLevels(gap: number, zoom: number): { fine: number; strength: number; wide: number } {
  let fine = gap * zoom
  if (!(fine > 0)) return { fine: CLOSEST, strength: 0, wide: 2 * CLOSEST }
  while (fine < CLOSEST) fine *= 2
  return { fine, strength: Math.min(1, (fine - CLOSEST) / CLOSEST), wide: fine * 2 }
}

/** The radius of a dot on screen: it goes with the zoom, and stays a dot. */
export function dotRadius(size: number, zoom: number): number {
  return Math.min(2, Math.max(0.6, (size * zoom) / 2))
}

/** Where the first dot stands, from the pane's corner: on the board's own round places. */
export function dotOffset(at: number, gap: number): number {
  return ((at % gap) + gap) % gap
}
